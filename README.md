# Snowflake Intelligence Dashboard

A beautiful, interactive dashboard for querying Snowflake Cortex Analyst with hierarchical drill-down capabilities.

![Dashboard Preview](https://via.placeholder.com/800x400?text=Dashboard+Preview)

## Features

- 🤖 **AI-Powered Queries** - Natural language questions via Cortex Analyst
- 📊 **Interactive Tree Table** - Hierarchical drill-down with expand/collapse
- 🎨 **Modern UI** - Dark theme with level-based coloring
- 📋 **Multiple Views** - Hierarchy view and flat table view
- 📈 **Summary Cards** - Automatic aggregation of measures
- 🐳 **Docker Ready** - Deploy locally or to Snowpark Container Services

## Quick Start

### Local Development

1. **Clone and navigate to the project:**
   ```bash
   cd snowflake_intelligence_docker
   ```

2. **Run with Docker Compose:**
   ```bash
   docker-compose up --build
   ```

3. **Open in browser:**
   ```
   http://localhost:8000
   ```

4. **Connect to Snowflake** using the sidebar form

### Run Without Docker

1. **Create virtual environment:**
   ```bash
   python -m venv venv
   source venv/bin/activate  # or venv\Scripts\activate on Windows
   ```

2. **Install dependencies:**
   ```bash
   pip install -r requirements.txt
   ```

3. **Run the app:**
   ```bash
   uvicorn app.main:app --reload --port 8000
   ```

## Deploy to Snowpark Container Services (SPCS)

### Prerequisites

- Snowflake account with SPCS enabled
- Docker installed locally
- ACCOUNTADMIN or appropriate privileges

### Step 1: Create Snowflake Objects

Run the SQL commands in `spcs/service.yaml`:

```sql
-- Create database and schema
CREATE DATABASE IF NOT EXISTS INTELLIGENCE_DASHBOARD;
USE DATABASE INTELLIGENCE_DASHBOARD;
CREATE SCHEMA IF NOT EXISTS APP;

-- Create compute pool
CREATE COMPUTE POOL DASHBOARD_POOL
    MIN_NODES = 1
    MAX_NODES = 2
    INSTANCE_FAMILY = CPU_X64_XS;

-- Create image repository
CREATE IMAGE REPOSITORY DASHBOARD_REPO;

-- Get repository URL
SHOW IMAGE REPOSITORIES;
```

### Step 2: Build and Push Docker Image

```bash
# Get your repository URL from the SHOW command above
# Format: <org>-<account>.registry.snowflakecomputing.com/intelligence_dashboard/app/dashboard_repo

# Login to Snowflake registry
docker login <org>-<account>.registry.snowflakecomputing.com -u <your_username>

# Build the image
docker build -t intelligence-dashboard:latest .

# Tag for Snowflake
docker tag intelligence-dashboard:latest \
    <org>-<account>.registry.snowflakecomputing.com/intelligence_dashboard/app/dashboard_repo/dashboard:latest

# Push to Snowflake
docker push <org>-<account>.registry.snowflakecomputing.com/intelligence_dashboard/app/dashboard_repo/dashboard:latest
```

### Step 3: Create the Service

```sql
CREATE SERVICE INTELLIGENCE_DASHBOARD_SERVICE
    IN COMPUTE POOL DASHBOARD_POOL
    FROM SPECIFICATION $$
    spec:
      containers:
        - name: dashboard
          image: /intelligence_dashboard/app/dashboard_repo/dashboard:latest
          env:
            SNOWFLAKE_WAREHOUSE: COMPUTE_WH
          resources:
            requests:
              cpu: 0.5
              memory: 1Gi
            limits:
              cpu: 1
              memory: 2Gi
      endpoints:
        - name: dashboard
          port: 8000
          public: true
    $$
    MIN_INSTANCES = 1
    MAX_INSTANCES = 2;
```

### Step 4: Access the Dashboard

```sql
-- Get the public URL
SHOW ENDPOINTS IN SERVICE INTELLIGENCE_DASHBOARD_SERVICE;
```

The dashboard will be available at the endpoint URL shown.

## Project Structure

```
snowflake_intelligence_docker/
├── app/
│   ├── __init__.py
│   ├── main.py              # FastAPI application
│   └── snowflake_client.py  # Snowflake connection & queries
├── static/
│   ├── css/
│   │   └── styles.css       # Dashboard styles
│   └── js/
│       └── app.js           # Frontend JavaScript
├── templates/
│   └── index.html           # Main HTML template
├── spcs/
│   └── service.yaml         # SPCS deployment SQL
├── Dockerfile
├── docker-compose.yml
├── requirements.txt
└── README.md
```

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `SNOWFLAKE_ACCOUNT` | Snowflake account identifier | - |
| `SNOWFLAKE_USER` | Username | - |
| `SNOWFLAKE_PASSWORD` | Password | - |
| `SNOWFLAKE_WAREHOUSE` | Warehouse name | `COMPUTE_WH` |
| `SNOWFLAKE_DATABASE` | Database name | - |
| `SNOWFLAKE_SCHEMA` | Schema name | `PUBLIC` |
| `SNOWFLAKE_ROLE` | Role (optional) | - |

Set these in `docker-compose.yml` or as environment variables for auto-connect on startup.

## Usage

### Query Modes

1. **AI Agent (Cortex Analyst)**
   - Enter natural language questions
   - Requires a semantic model path (e.g., `@db.schema.stage/model.yaml`)
   - AI generates and executes SQL

2. **Direct SQL**
   - Write SQL queries directly
   - No semantic model required

### Tree Table

- Click on any row to **expand/collapse** children
- Rows are colored by hierarchy level
- Values automatically aggregate up the hierarchy
- Grand total shown at the bottom

### Keyboard Shortcuts

- `Cmd/Ctrl + Enter` - Run query

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/` | GET | Dashboard UI |
| `/api/connect` | POST | Connect to Snowflake |
| `/api/disconnect` | POST | Disconnect |
| `/api/connection-status` | GET | Check connection |
| `/api/semantic-models` | POST | List available models |
| `/api/query` | POST | Execute query |
| `/api/health` | GET | Health check |

## Troubleshooting

### Connection Issues

- Verify account format: `org-account` or `account.region`
- Check warehouse is running
- Ensure user has appropriate privileges

### SPCS Deployment

```sql
-- Check service status
DESCRIBE SERVICE INTELLIGENCE_DASHBOARD_SERVICE;

-- View logs
SELECT SYSTEM$GET_SERVICE_LOGS('INTELLIGENCE_DASHBOARD_SERVICE', 0, 'dashboard');

-- Check compute pool
DESCRIBE COMPUTE POOL DASHBOARD_POOL;
```

### Common Errors

- **"Token file not found"** - Running locally but code expects SPCS environment
- **"Warehouse not found"** - Warehouse doesn't exist or user lacks access
- **"Semantic model not found"** - Check the model path is correct

## License

MIT License - Feel free to use and modify.

