-- ============================================
-- Snowflake Intelligence Dashboard - SPCS Deployment
-- Run this script to deploy the dashboard to SPCS
-- ============================================

-- Step 1: Set your variables (UPDATE THESE!)
SET dashboard_db = 'INTELLIGENCE_DASHBOARD';
SET dashboard_schema = 'APP';
SET dashboard_warehouse = 'COMPUTE_WH';
SET compute_pool_name = 'DASHBOARD_POOL';
SET service_name = 'INTELLIGENCE_DASHBOARD_SVC';

-- ============================================
-- Step 2: Create database objects
-- ============================================

CREATE DATABASE IF NOT EXISTS IDENTIFIER($dashboard_db);
USE DATABASE IDENTIFIER($dashboard_db);

CREATE SCHEMA IF NOT EXISTS IDENTIFIER($dashboard_schema);
USE SCHEMA IDENTIFIER($dashboard_schema);

-- Create image repository
CREATE IMAGE REPOSITORY IF NOT EXISTS DASHBOARD_IMAGES;

-- Show repository URL (you'll need this for docker push)
SHOW IMAGE REPOSITORIES LIKE 'DASHBOARD_IMAGES';
-- Note the "repository_url" column - use this for docker login/push

-- ============================================
-- Step 3: Create compute pool
-- ============================================

CREATE COMPUTE POOL IF NOT EXISTS IDENTIFIER($compute_pool_name)
    MIN_NODES = 1
    MAX_NODES = 1
    INSTANCE_FAMILY = CPU_X64_XS
    AUTO_RESUME = TRUE
    AUTO_SUSPEND_SECS = 300;

-- Wait for compute pool to be ready
-- DESCRIBE COMPUTE POOL IDENTIFIER($compute_pool_name);

-- ============================================
-- Step 4: Create the service
-- Run AFTER pushing the Docker image!
-- ============================================

/*
-- First, push your Docker image (run in terminal):
-- 
-- docker login <repository_url> -u <username>
-- docker build -t intelligence-dashboard:latest .
-- docker tag intelligence-dashboard:latest <repository_url>/dashboard:v1
-- docker push <repository_url>/dashboard:v1
--
-- Then run the CREATE SERVICE below:

CREATE SERVICE IF NOT EXISTS IDENTIFIER($service_name)
    IN COMPUTE POOL IDENTIFIER($compute_pool_name)
    FROM SPECIFICATION $$
spec:
  containers:
    - name: dashboard
      image: /intelligence_dashboard/app/dashboard_images/dashboard:v1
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
    MAX_INSTANCES = 1
    EXTERNAL_ACCESS_INTEGRATIONS = ()
    COMMENT = 'Snowflake Intelligence Dashboard - Interactive Cortex Analyst UI';

*/

-- ============================================
-- Step 5: Check status and get URL
-- ============================================

-- Check service status
-- DESCRIBE SERVICE IDENTIFIER($service_name);

-- Get the public endpoint URL
-- SHOW ENDPOINTS IN SERVICE IDENTIFIER($service_name);

-- View logs if needed
-- SELECT SYSTEM$GET_SERVICE_LOGS($service_name, 0, 'dashboard', 100);

-- ============================================
-- Step 6: Grant access to users/roles
-- ============================================

-- Grant usage to other roles
-- GRANT USAGE ON SERVICE IDENTIFIER($service_name) TO ROLE <role_name>;

-- ============================================
-- Cleanup (if needed)
-- ============================================

-- DROP SERVICE IF EXISTS IDENTIFIER($service_name);
-- DROP COMPUTE POOL IF EXISTS IDENTIFIER($compute_pool_name);
-- DROP IMAGE REPOSITORY IF EXISTS DASHBOARD_IMAGES;

