"""
Snowflake client for connecting and querying Cortex Analyst.
"""

import json
import os
from typing import Optional, Dict, Any, List
import snowflake.connector
from snowflake.connector import DictCursor


class SnowflakeClient:
    """Client for Snowflake connections and Cortex Analyst queries."""
    
    def __init__(
        self,
        account: str,
        user: str,
        password: str,
        warehouse: str,
        database: str,
        schema: str,
        role: Optional[str] = None,
        token: Optional[str] = None,
        host: Optional[str] = None
    ):
        self.account = account
        self.user = user
        self.warehouse = warehouse
        self.database = database
        self.schema = schema
        self.role = role
        self._conn = None
        
        # Build connection parameters
        conn_params = {
            "account": account,
            "user": user,
            "warehouse": warehouse,
            "database": database,
            "schema": schema,
        }
        
        if token and host:
            # SPCS token-based authentication
            conn_params["token"] = token
            conn_params["host"] = host
            conn_params["authenticator"] = "oauth"
        else:
            conn_params["password"] = password
        
        if role:
            conn_params["role"] = role
        
        self._conn = snowflake.connector.connect(**conn_params)
    
    @classmethod
    def from_spcs_environment(cls) -> "SnowflakeClient":
        """Create client from SPCS environment variables."""
        host = os.getenv("SNOWFLAKE_HOST")
        account = os.getenv("SNOWFLAKE_ACCOUNT")
        
        # Read token from mounted file in SPCS
        token_path = "/snowflake/session/token"
        if os.path.exists(token_path):
            with open(token_path, "r") as f:
                token = f.read().strip()
        else:
            raise ValueError("SPCS token file not found")
        
        return cls(
            account=account or host.split(".")[0],
            user="",  # Not needed for token auth
            password="",  # Not needed for token auth
            warehouse=os.getenv("SNOWFLAKE_WAREHOUSE", "COMPUTE_WH"),
            database=os.getenv("SNOWFLAKE_DATABASE", ""),
            schema=os.getenv("SNOWFLAKE_SCHEMA", "PUBLIC"),
            role=os.getenv("SNOWFLAKE_ROLE"),
            token=token,
            host=host
        )
    
    def is_connected(self) -> bool:
        """Check if connection is active."""
        return self._conn is not None and not self._conn.is_closed()
    
    def test_connection(self) -> Dict[str, str]:
        """Test connection and return info."""
        cursor = self._conn.cursor(DictCursor)
        cursor.execute("SELECT CURRENT_ACCOUNT() as account, CURRENT_USER() as user, CURRENT_ROLE() as role")
        row = cursor.fetchone()
        cursor.close()
        return {
            "account": row["ACCOUNT"],
            "user": row["USER"],
            "role": row["ROLE"]
        }
    
    def get_connection_info(self) -> Dict[str, str]:
        """Get current connection info."""
        return {
            "account": self.account,
            "user": self.user,
            "warehouse": self.warehouse,
            "database": self.database,
            "schema": self.schema,
            "role": self.role or "DEFAULT"
        }
    
    def close(self):
        """Close the connection."""
        if self._conn:
            self._conn.close()
            self._conn = None
    
    def list_semantic_models(self, database: str, schema: str) -> List[Dict[str, str]]:
        """List YAML files in stages that could be semantic models."""
        models = []
        cursor = self._conn.cursor(DictCursor)
        
        try:
            # List stages in the schema
            cursor.execute(f"SHOW STAGES IN {database}.{schema}")
            stages = cursor.fetchall()
            
            for stage in stages:
                stage_name = stage.get("name", "")
                try:
                    # List files in each stage
                    cursor.execute(f"LIST @{database}.{schema}.{stage_name}")
                    files = cursor.fetchall()
                    
                    for file in files:
                        file_name = file.get("name", "")
                        if file_name.endswith(".yaml") or file_name.endswith(".yml"):
                            # Build the full path
                            full_path = f"@{database}.{schema}.{stage_name}/{file_name.split('/')[-1]}"
                            models.append({
                                "name": file_name.split("/")[-1],
                                "path": full_path,
                                "stage": stage_name,
                                "database": database,
                                "schema": schema
                            })
                except Exception:
                    continue
        except Exception as e:
            print(f"Error listing semantic models: {e}")
        finally:
            cursor.close()
        
        return models
    
    def list_all_semantic_models(self) -> List[Dict[str, str]]:
        """List all semantic models across accessible databases."""
        all_models = []
        cursor = self._conn.cursor(DictCursor)
        
        try:
            # Get list of databases
            cursor.execute("SHOW DATABASES")
            databases = cursor.fetchall()
            
            for db in databases:
                db_name = db.get("name", "")
                if db_name.startswith("SNOWFLAKE"):
                    continue  # Skip system databases
                
                try:
                    # Get schemas in this database
                    cursor.execute(f"SHOW SCHEMAS IN DATABASE {db_name}")
                    schemas = cursor.fetchall()
                    
                    for schema in schemas:
                        schema_name = schema.get("name", "")
                        if schema_name in ("INFORMATION_SCHEMA", "PUBLIC"):
                            continue
                        
                        # Find models in this schema
                        models = self.list_semantic_models(db_name, schema_name)
                        all_models.extend(models)
                        
                except Exception:
                    continue
                    
        except Exception as e:
            print(f"Error listing all semantic models: {e}")
        finally:
            cursor.close()
        
        # Also check current database/schema
        if self.database and self.schema:
            try:
                current_models = self.list_semantic_models(self.database, self.schema)
                # Add if not already in list
                existing_paths = {m["path"] for m in all_models}
                for m in current_models:
                    if m["path"] not in existing_paths:
                        all_models.append(m)
            except Exception:
                pass
        
        return all_models
    
    def query_cortex_analyst(self, question: str, semantic_model_path: str) -> Dict[str, Any]:
        """
        Query using Cortex LLM to generate SQL based on user question.
        Uses COMPLETE function with a simple string prompt.
        """
        cursor = self._conn.cursor(DictCursor)
        
        try:
            # First, get schema context
            schema_context = self._get_schema_context(semantic_model_path)
            
            # Build prompt as a single string
            prompt = f"""You are a SQL expert for Snowflake. Generate a valid Snowflake SQL query.

DATABASE SCHEMA:
{schema_context}

USER QUESTION: {question}

RULES:
- Return ONLY the SQL query, nothing else
- No explanations, no markdown, just pure SQL
- Use proper Snowflake SQL syntax
- Include GROUP BY for aggregations
- Use appropriate column names from the schema above

SQL:"""

            # Escape single quotes in prompt
            escaped_prompt = prompt.replace("'", "''")
            
            # Use CORTEX.COMPLETE with simple string format
            sql = f"""SELECT SNOWFLAKE.CORTEX.COMPLETE('llama3.1-70b', '{escaped_prompt}') as response"""
            
            cursor.execute(sql)
            result = cursor.fetchone()
            
            if result and result.get("RESPONSE"):
                sql_query = result["RESPONSE"].strip()
                
                # Clean up response - remove markdown code blocks if present
                if sql_query.startswith("```"):
                    lines = sql_query.split("\n")
                    # Remove first line (```sql or ```) and last line (```)
                    sql_query = "\n".join(
                        line for line in lines[1:] 
                        if line.strip() != "```"
                    )
                sql_query = sql_query.strip()
                
                # Remove any "SQL:" prefix
                if sql_query.upper().startswith("SQL:"):
                    sql_query = sql_query[4:].strip()
                
                if sql_query:
                    return self._execute_and_format(sql_query, f"AI-generated query for: {question}")
                
                return {"success": False, "error": "Could not generate SQL from response"}
            
            return {"success": False, "error": "No response from Cortex"}
        
        except Exception as e:
            error_msg = str(e)
            return {
                "success": False, 
                "error": f"Cortex query failed: {error_msg}. Try 'Direct SQL' mode instead."
            }
        finally:
            cursor.close()
    
    def _get_schema_context(self, semantic_model_path: str) -> str:
        """Try to get schema context from semantic model or database."""
        cursor = self._conn.cursor(DictCursor)
        context_parts = []
        
        try:
            # Try to read the semantic model file
            if semantic_model_path and semantic_model_path.startswith("@"):
                try:
                    cursor.execute(f"SELECT $1 FROM {semantic_model_path}")
                    content = cursor.fetchone()
                    if content:
                        context_parts.append(f"Semantic Model:\n{list(content.values())[0][:2000]}")
                except Exception:
                    pass
            
            # Get table information from current database/schema
            try:
                cursor.execute(f"""
                    SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE 
                    FROM {self.database}.INFORMATION_SCHEMA.COLUMNS 
                    WHERE TABLE_SCHEMA = '{self.schema}'
                    ORDER BY TABLE_NAME, ORDINAL_POSITION
                    LIMIT 100
                """)
                columns = cursor.fetchall()
                
                if columns:
                    tables = {}
                    for col in columns:
                        tbl = col["TABLE_NAME"]
                        if tbl not in tables:
                            tables[tbl] = []
                        tables[tbl].append(f"{col['COLUMN_NAME']} ({col['DATA_TYPE']})")
                    
                    schema_str = "\n".join([
                        f"Table: {tbl}\n  Columns: {', '.join(cols)}" 
                        for tbl, cols in tables.items()
                    ])
                    context_parts.append(f"Available Tables:\n{schema_str}")
            except Exception:
                pass
            
        except Exception as e:
            print(f"Error getting schema context: {e}")
        finally:
            cursor.close()
        
        return "\n\n".join(context_parts) if context_parts else "No schema information available. Please specify table names in your question."
    
    def execute_sql(self, sql: str) -> Dict[str, Any]:
        """Execute SQL directly and return results."""
        return self._execute_and_format(sql)
    
    def _execute_and_format(self, sql: str, explanation: str = "") -> Dict[str, Any]:
        """Execute SQL and format results for the frontend."""
        cursor = self._conn.cursor(DictCursor)
        
        try:
            cursor.execute(sql)
            rows = cursor.fetchall()
            
            if not rows:
                return {
                    "success": True,
                    "sql": sql,
                    "explanation": explanation,
                    "data": [],
                    "columns": [],
                    "row_count": 0
                }
            
            # Get column info
            columns = []
            for desc in cursor.description:
                col_name = desc[0]
                col_type = "string"
                
                # Determine column type based on type code
                # Snowflake type codes: 0=FIXED, 1=REAL, 2=TEXT, 3=DATE, 4=TIMESTAMP, etc.
                type_code = desc[1]
                if type_code in (0, 1):  # FIXED (decimal/int), REAL (float)
                    col_type = "number"
                elif type_code in (3, 4, 5, 6, 7, 8, 9, 10, 11, 12):  # Date/time types
                    col_type = "date"
                
                columns.append({
                    "name": col_name,
                    "type": col_type,
                    "is_measure": col_type == "number"
                })
            
            # Convert data
            data = []
            for row in rows:
                data.append({k: self._serialize_value(v) for k, v in row.items()})
            
            return {
                "success": True,
                "sql": sql,
                "explanation": explanation,
                "data": data,
                "columns": columns,
                "row_count": len(data)
            }
        
        except Exception as e:
            return {"success": False, "error": str(e), "sql": sql}
        finally:
            cursor.close()
    
    def _serialize_value(self, value: Any) -> Any:
        """Serialize a value for JSON response."""
        if value is None:
            return None
        if isinstance(value, (int, float, str, bool)):
            return value
        # Handle dates, decimals, etc.
        return str(value)
