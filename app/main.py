"""
FastAPI backend for Snowflake Intelligence Dashboard.
Auto-connects when running in Snowpark Container Services.
"""

from fastapi import FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional, List, Dict, Any
import os

from .snowflake_client import SnowflakeClient

app = FastAPI(
    title="Snowflake Intelligence Dashboard",
    description="Interactive dashboard for Snowflake Cortex Analyst",
    version="1.0.0"
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static files and templates
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")

# Global state
snowflake_client: Optional[SnowflakeClient] = None
is_spcs_environment: bool = False


class ConnectionRequest(BaseModel):
    account: str
    user: str
    password: str
    warehouse: str
    database: str
    schema_name: str
    role: Optional[str] = None


class QueryRequest(BaseModel):
    question: str
    semantic_model_path: str
    mode: str = "cortex"


class SemanticModelRequest(BaseModel):
    database: Optional[str] = None
    schema_name: Optional[str] = None


@app.get("/")
async def root(request: Request):
    """Serve the main dashboard page."""
    return templates.TemplateResponse("index.html", {
        "request": request,
        "is_spcs": is_spcs_environment
    })


@app.get("/api/environment")
async def get_environment():
    """Return environment info for the frontend."""
    return {
        "is_spcs": is_spcs_environment,
        "connected": snowflake_client is not None and snowflake_client.is_connected(),
        "info": snowflake_client.get_connection_info() if snowflake_client else None
    }


@app.post("/api/connect")
async def connect(conn: ConnectionRequest):
    """Establish connection to Snowflake (for local dev)."""
    global snowflake_client
    try:
        snowflake_client = SnowflakeClient(
            account=conn.account,
            user=conn.user,
            password=conn.password,
            warehouse=conn.warehouse,
            database=conn.database,
            schema=conn.schema_name,
            role=conn.role
        )
        info = snowflake_client.test_connection()
        return {"success": True, "info": info}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/api/connection-status")
async def connection_status():
    """Check if connected to Snowflake."""
    if snowflake_client and snowflake_client.is_connected():
        return {
            "connected": True, 
            "info": snowflake_client.get_connection_info(),
            "is_spcs": is_spcs_environment
        }
    return {"connected": False, "is_spcs": is_spcs_environment}


@app.post("/api/disconnect")
async def disconnect():
    """Disconnect from Snowflake."""
    global snowflake_client
    if snowflake_client and not is_spcs_environment:
        snowflake_client.close()
        snowflake_client = None
    return {"success": True}


@app.get("/api/semantic-models")
async def list_semantic_models_get():
    """List all available semantic models (auto-scan)."""
    if not snowflake_client:
        raise HTTPException(status_code=400, detail="Not connected to Snowflake")
    try:
        models = snowflake_client.list_all_semantic_models()
        return {"models": models}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/semantic-models")
async def list_semantic_models_post(req: SemanticModelRequest):
    """List available semantic models in specific location."""
    if not snowflake_client:
        raise HTTPException(status_code=400, detail="Not connected to Snowflake")
    try:
        if req.database and req.schema_name:
            models = snowflake_client.list_semantic_models(req.database, req.schema_name)
        else:
            models = snowflake_client.list_all_semantic_models()
        return {"models": models}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/query")
async def query(req: QueryRequest):
    """Query Cortex Analyst or run direct SQL."""
    if not snowflake_client:
        raise HTTPException(status_code=400, detail="Not connected to Snowflake")
    
    try:
        if req.mode == "cortex":
            result = snowflake_client.query_cortex_analyst(
                question=req.question,
                semantic_model_path=req.semantic_model_path
            )
        else:
            result = snowflake_client.execute_sql(req.question)
        
        return result
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/api/health")
async def health():
    """Health check endpoint."""
    return {
        "status": "healthy", 
        "service": "snowflake-intelligence-dashboard",
        "connected": snowflake_client is not None and snowflake_client.is_connected(),
        "is_spcs": is_spcs_environment
    }


@app.on_event("startup")
async def startup_event():
    """Auto-connect on startup if in SPCS or env vars are set."""
    global snowflake_client, is_spcs_environment
    
    # Check for SPCS environment (token file exists)
    token_path = "/snowflake/session/token"
    if os.path.exists(token_path):
        is_spcs_environment = True
        try:
            snowflake_client = SnowflakeClient.from_spcs_environment()
            print("✅ Auto-connected to Snowflake via SPCS OAuth token")
        except Exception as e:
            print(f"⚠️ SPCS auto-connect failed: {e}")
    
    # Fallback: Check for environment variable credentials
    elif os.getenv("SNOWFLAKE_ACCOUNT") and os.getenv("SNOWFLAKE_USER"):
        try:
            snowflake_client = SnowflakeClient(
                account=os.getenv("SNOWFLAKE_ACCOUNT"),
                user=os.getenv("SNOWFLAKE_USER"),
                password=os.getenv("SNOWFLAKE_PASSWORD", ""),
                warehouse=os.getenv("SNOWFLAKE_WAREHOUSE", "COMPUTE_WH"),
                database=os.getenv("SNOWFLAKE_DATABASE", ""),
                schema=os.getenv("SNOWFLAKE_SCHEMA", "PUBLIC"),
                role=os.getenv("SNOWFLAKE_ROLE")
            )
            print("✅ Auto-connected to Snowflake via environment variables")
        except Exception as e:
            print(f"⚠️ Env var auto-connect failed: {e}")
    else:
        print("ℹ️ Running in local mode - manual connection required")
