/**
 * Snowflake Intelligence Dashboard - Frontend Application
 * Supports SPCS auto-connect and agent selection
 */

// ============================================
// State Management
// ============================================

const state = {
    connected: false,
    isSpcs: false,
    queryMode: 'cortex',
    currentData: null,
    columns: null,
    expandedNodes: new Set(),
    hierarchyColumns: [],
    measureColumns: [],
    agents: []
};

// ============================================
// DOM Elements
// ============================================

const elements = {
    // Connection
    connectionForm: document.getElementById('connection-form'),
    connectionStatus: document.getElementById('connection-status'),
    connectedInfo: document.getElementById('connected-info'),
    connectBtn: document.getElementById('connect-btn'),
    disconnectBtn: document.getElementById('disconnect-btn'),
    spcsBadge: document.getElementById('spcs-badge'),
    
    // Agent Selection
    agentSelect: document.getElementById('agent-select'),
    agentLoading: document.getElementById('agent-loading'),
    refreshAgentsBtn: document.getElementById('refresh-agents-btn'),
    semanticModelInput: document.getElementById('semantic-model'),
    
    // Query
    queryInput: document.getElementById('query-input'),
    runQueryBtn: document.getElementById('run-query-btn'),
    modeBtns: document.querySelectorAll('.mode-btn'),
    
    // Results
    resultsSection: document.getElementById('results-section'),
    summaryCards: document.getElementById('summary-cards'),
    treeTable: document.getElementById('tree-table'),
    dataTable: document.getElementById('data-table'),
    treeView: document.getElementById('tree-view'),
    tableView: document.getElementById('table-view'),
    tabBtns: document.querySelectorAll('.tab-btn'),
    sqlCode: document.getElementById('sql-code'),
    sqlDisplay: document.getElementById('sql-display'),
    copySqlBtn: document.getElementById('copy-sql-btn'),
    
    // States
    loadingOverlay: document.getElementById('loading-overlay'),
    emptyState: document.getElementById('empty-state'),
    emptyStateMessage: document.getElementById('empty-state-message')
};

// ============================================
// API Functions
// ============================================

async function apiCall(endpoint, method = 'GET', data = null) {
    const options = {
        method,
        headers: { 'Content-Type': 'application/json' }
    };
    
    if (data) {
        options.body = JSON.stringify(data);
    }
    
    const response = await fetch(`/api${endpoint}`, options);
    const result = await response.json();
    
    if (!response.ok) {
        throw new Error(result.detail || 'API request failed');
    }
    
    return result;
}

// ============================================
// Initialization & Auto-Connect
// ============================================

async function initialize() {
    try {
        // Check environment and connection status
        const envResult = await apiCall('/environment');
        
        state.isSpcs = envResult.is_spcs;
        state.connected = envResult.connected;
        
        if (state.isSpcs) {
            // SPCS mode - hide connection form, show badge
            elements.connectionForm.classList.add('hidden');
            elements.spcsBadge.classList.remove('hidden');
            if (elements.disconnectBtn) {
                elements.disconnectBtn.classList.add('hidden');
            }
        }
        
        if (state.connected) {
            updateConnectionUI(envResult.info);
            // Auto-load agents
            await loadAgents();
        } else if (!state.isSpcs) {
            // Show connection form for local dev
            elements.connectionForm.classList.remove('hidden');
            updateConnectionStatus('disconnected', 'Disconnected');
        }
        
    } catch (error) {
        console.error('Initialization error:', error);
        // Fallback to manual connection
        elements.connectionForm.classList.remove('hidden');
        updateConnectionStatus('disconnected', 'Disconnected');
    }
}

function updateConnectionStatus(status, text) {
    elements.connectionStatus.className = `connection-status ${status}`;
    elements.connectionStatus.querySelector('.status-text').textContent = text;
}

function updateConnectionUI(info) {
    if (info) {
        updateConnectionStatus('connected', 'Connected');
        elements.connectionForm.classList.add('hidden');
        elements.connectedInfo.classList.remove('hidden');
        
        document.getElementById('info-account').textContent = info.account || '-';
        document.getElementById('info-user').textContent = info.user || '-';
        document.getElementById('info-role').textContent = info.role || 'DEFAULT';
        
        state.connected = true;
    } else {
        updateConnectionStatus('disconnected', 'Disconnected');
        if (!state.isSpcs) {
            elements.connectionForm.classList.remove('hidden');
        }
        elements.connectedInfo.classList.add('hidden');
        state.connected = false;
    }
}

// ============================================
// Connection Management
// ============================================

async function connect(formData) {
    try {
        showLoading(true);
        
        const result = await apiCall('/connect', 'POST', {
            account: formData.get('account'),
            user: formData.get('user'),
            password: formData.get('password'),
            warehouse: formData.get('warehouse'),
            database: formData.get('database'),
            schema_name: formData.get('schema'),
            role: formData.get('role') || null
        });
        
        if (result.success) {
            updateConnectionUI(result.info);
            await loadAgents();
        }
    } catch (error) {
        alert(`Connection failed: ${error.message}`);
    } finally {
        showLoading(false);
    }
}

async function disconnect() {
    if (state.isSpcs) return; // Can't disconnect in SPCS
    
    try {
        await apiCall('/disconnect', 'POST');
        updateConnectionUI(null);
        clearAgents();
    } catch (error) {
        console.error('Disconnect error:', error);
    }
}

// ============================================
// Agent/Model Management
// ============================================

async function loadAgents() {
    if (!state.connected) return;
    
    try {
        elements.agentLoading.classList.remove('hidden');
        elements.agentSelect.disabled = true;
        
        const result = await apiCall('/semantic-models');
        state.agents = result.models || [];
        
        renderAgentSelect();
        
    } catch (error) {
        console.error('Failed to load agents:', error);
        elements.agentSelect.innerHTML = '<option value="">Error loading agents</option>';
    } finally {
        elements.agentLoading.classList.add('hidden');
        elements.agentSelect.disabled = false;
    }
}

function renderAgentSelect() {
    if (state.agents.length === 0) {
        elements.agentSelect.innerHTML = '<option value="">No agents found</option>';
        return;
    }
    
    let html = '<option value="">-- Select an Agent --</option>';
    
    state.agents.forEach(agent => {
        const displayName = agent.name.replace('.yaml', '').replace('.yml', '').replace(/_/g, ' ');
        const location = agent.database ? `${agent.database}.${agent.schema}` : '';
        html += `<option value="${agent.path}" title="${agent.path}">${displayName}${location ? ` (${location})` : ''}</option>`;
    });
    
    elements.agentSelect.innerHTML = html;
}

function clearAgents() {
    state.agents = [];
    elements.agentSelect.innerHTML = '<option value="">-- Connect first --</option>';
}

function getSelectedAgent() {
    // First check dropdown, then manual input
    const selectValue = elements.agentSelect.value;
    if (selectValue) return selectValue;
    
    return elements.semanticModelInput.value.trim();
}

// ============================================
// Query Execution
// ============================================

async function runQuery() {
    const question = elements.queryInput.value.trim();
    if (!question) {
        alert('Please enter a question or SQL query');
        return;
    }
    
    if (!state.connected) {
        alert('Please connect to Snowflake first');
        return;
    }
    
    const semanticModelPath = getSelectedAgent();
    if (state.queryMode === 'cortex' && !semanticModelPath) {
        alert('Please select an agent or enter a semantic model path');
        return;
    }
    
    try {
        showLoading(true);
        elements.emptyState.classList.add('hidden');
        
        const result = await apiCall('/query', 'POST', {
            question,
            semantic_model_path: semanticModelPath,
            mode: state.queryMode
        });
        
        if (result.success) {
            processQueryResult(result);
        } else {
            throw new Error(result.error || 'Query failed');
        }
    } catch (error) {
        alert(`Query failed: ${error.message}`);
        elements.emptyState.classList.remove('hidden');
    } finally {
        showLoading(false);
    }
}

function processQueryResult(result) {
    state.currentData = result.data;
    state.columns = result.columns;
    state.expandedNodes = new Set();
    
    analyzeColumns(result.columns, result.data);
    
    elements.resultsSection.classList.add('active');
    
    renderSummaryCards();
    renderTreeTable();
    renderDataTable();
    
    if (result.sql) {
        elements.sqlCode.textContent = result.sql;
        elements.sqlDisplay.classList.remove('hidden');
    } else {
        elements.sqlDisplay.classList.add('hidden');
    }
}

function analyzeColumns(columns, data) {
    state.hierarchyColumns = [];
    state.measureColumns = [];
    
    if (!data || data.length === 0) {
        state.hierarchyColumns = columns.map(c => c.name);
        return;
    }
    
    columns.forEach(col => {
        const colName = col.name;
        const values = data.map(r => r[colName]).filter(v => v !== null && v !== undefined);
        
        if (values.length === 0) {
            state.hierarchyColumns.push(colName);
            return;
        }
        
        const allNumeric = values.every(v => {
            if (typeof v === 'number') return true;
            if (typeof v === 'string') {
                const trimmed = v.trim();
                if (trimmed === '') return false;
                const num = Number(trimmed);
                return !isNaN(num) && String(num) === trimmed;
            }
            return false;
        });
        
        const measureNamePattern = /^(count|sum|total|amount|avg|average|min|max|quantity|qty|num_|number_of)/i;
        const looksLikeMeasureName = measureNamePattern.test(colName) || 
            /_count$/i.test(colName) || 
            /_sum$/i.test(colName) || 
            /_total$/i.test(colName) ||
            /_amount$/i.test(colName);
        
        const dimensionNamePattern = /^(date|month|year|week|day|email|name|type|category|status|region|country|city|id|code)/i;
        const looksLikeDimensionName = dimensionNamePattern.test(colName) ||
            /_date$/i.test(colName) ||
            /_name$/i.test(colName) ||
            /_type$/i.test(colName) ||
            /_id$/i.test(colName);
        
        if (looksLikeDimensionName) {
            state.hierarchyColumns.push(colName);
        } else if (looksLikeMeasureName && allNumeric) {
            state.measureColumns.push(colName);
        } else if (allNumeric) {
            const uniqueValues = new Set(values.map(v => String(v)));
            const uniqueRatio = uniqueValues.size / values.length;
            const hasDecimals = values.some(v => {
                const num = typeof v === 'number' ? v : parseFloat(v);
                return !Number.isInteger(num);
            });
            
            if ((uniqueRatio > 0.5 || hasDecimals) && !looksLikeDimensionName) {
                state.measureColumns.push(colName);
            } else {
                state.hierarchyColumns.push(colName);
            }
        } else {
            state.hierarchyColumns.push(colName);
        }
    });
    
    if (state.measureColumns.length === 0 && state.hierarchyColumns.length > 1) {
        const lastCol = state.hierarchyColumns[state.hierarchyColumns.length - 1];
        const lastValues = data.map(r => r[lastCol]);
        const lastAllNumeric = lastValues.every(v => typeof v === 'number' || !isNaN(parseFloat(v)));
        if (lastAllNumeric) {
            state.measureColumns.push(state.hierarchyColumns.pop());
        }
    }
    
    console.log('Hierarchy columns:', state.hierarchyColumns);
    console.log('Measure columns:', state.measureColumns);
}

// ============================================
// Summary Cards
// ============================================

function renderSummaryCards() {
    const cards = state.measureColumns.map(col => {
        const values = state.currentData.map(r => parseFloat(r[col]) || 0);
        const total = values.reduce((a, b) => a + b, 0);
        
        return `
            <div class="summary-card">
                <div class="card-label">${col.replace(/_/g, ' ')}</div>
                <div class="card-value">${formatNumber(total, col)}</div>
            </div>
        `;
    });
    
    cards.unshift(`
        <div class="summary-card">
            <div class="card-label">Total Rows</div>
            <div class="card-value">${state.currentData.length.toLocaleString()}</div>
        </div>
    `);
    
    cards.push(`
        <div class="summary-card">
            <div class="card-label">Hierarchy Levels</div>
            <div class="card-value">${state.hierarchyColumns.length}</div>
        </div>
    `);
    
    elements.summaryCards.innerHTML = cards.join('');
}

// ============================================
// Tree Table
// ============================================

function renderTreeTable() {
    const numLevels = state.hierarchyColumns.length;
    
    if (numLevels === 0) {
        elements.treeTable.innerHTML = '<p style="padding: 20px; color: var(--text-muted);">No hierarchy columns detected</p>';
        return;
    }
    
    const headerCols = [
        `<div class="col-label">${state.hierarchyColumns.join(' → ').replace(/_/g, ' ').toUpperCase()}</div>`,
        ...state.measureColumns.map(c => `<div class="col-value">${c.replace(/_/g, ' ').toUpperCase()}</div>`)
    ].join('');
    
    const treeHTML = buildTreeLevel(state.currentData, 0, []);
    
    const grandTotals = state.measureColumns.map(col => {
        const total = state.currentData.reduce((sum, r) => sum + (parseFloat(r[col]) || 0), 0);
        return `<div class="col-value">${formatNumber(total, col)}</div>`;
    }).join('');
    
    elements.treeTable.innerHTML = `
        <div class="tree-header">${headerCols}</div>
        <div class="tree-body">${treeHTML}</div>
        <div class="tree-total">
            <div class="col-label">📊 Grand Total</div>
            ${grandTotals}
        </div>
    `;
    
    elements.treeTable.querySelectorAll('.tree-cell.label-cell[data-expandable="true"]').forEach(cell => {
        cell.addEventListener('click', () => {
            const row = cell.closest('.tree-row');
            toggleNode(row.dataset.key);
        });
    });
}

function buildTreeLevel(data, level, path) {
    const numLevels = state.hierarchyColumns.length;
    
    if (level >= numLevels || !data || data.length === 0) {
        return '';
    }
    
    const currentCol = state.hierarchyColumns[level];
    const groups = groupBy(data, currentCol);
    const indent = level * 28;
    const hasNextLevel = level < numLevels - 1;
    
    let html = '';
    const sortedKeys = Object.keys(groups).sort();
    
    for (const name of sortedKeys) {
        const rows = groups[name];
        const nodeKey = [...path, String(name)].join('::');
        const isExpanded = state.expandedNodes.has(nodeKey);
        const displayName = name !== null && name !== undefined && name !== 'N/A' ? name : 'N/A';
        
        const aggregates = state.measureColumns.map(mc => {
            const total = rows.reduce((sum, r) => sum + (parseFloat(r[mc]) || 0), 0);
            return `<div class="tree-cell value-cell">${formatNumber(total, mc)}</div>`;
        }).join('');
        
        const caret = hasNextLevel 
            ? `<span class="tree-caret ${isExpanded ? 'expanded' : ''}">▶</span>` 
            : '<span class="tree-caret-spacer"></span>';
        
        html += `
            <div class="tree-row" data-level="${level}" data-key="${nodeKey}" data-expanded="${isExpanded}">
                <div class="tree-cell label-cell" data-expandable="${hasNextLevel}" style="padding-left: ${indent + 12}px;">
                    ${caret}
                    <span class="tree-label">${displayName}</span>
                </div>
                ${aggregates}
            </div>
        `;
        
        if (hasNextLevel) {
            const childrenHTML = buildTreeLevel(rows, level + 1, [...path, String(name)]);
            if (childrenHTML) {
                html += `<div class="tree-children ${isExpanded ? '' : 'collapsed'}" data-parent="${nodeKey}">${childrenHTML}</div>`;
            }
        }
    }
    
    return html;
}

function toggleNode(nodeKey) {
    if (state.expandedNodes.has(nodeKey)) {
        state.expandedNodes.delete(nodeKey);
    } else {
        state.expandedNodes.add(nodeKey);
    }
    renderTreeTable();
}

// ============================================
// Data Table
// ============================================

function renderDataTable() {
    if (!state.currentData || state.currentData.length === 0) {
        elements.dataTable.innerHTML = '<p>No data</p>';
        return;
    }
    
    const allCols = [...state.hierarchyColumns, ...state.measureColumns];
    
    const thead = `<tr>${allCols.map(c => `<th>${c.replace(/_/g, ' ')}</th>`).join('')}</tr>`;
    
    const tbody = state.currentData.map(row => {
        return `<tr>${allCols.map(c => {
            const val = row[c];
            const isNumeric = state.measureColumns.includes(c);
            return `<td class="${isNumeric ? 'numeric' : ''}">${isNumeric ? formatNumber(val, c) : (val || '-')}</td>`;
        }).join('')}</tr>`;
    }).join('');
    
    elements.dataTable.querySelector('thead').innerHTML = thead;
    elements.dataTable.querySelector('tbody').innerHTML = tbody;
}

// ============================================
// Utilities
// ============================================

function formatNumber(value, columnName = '') {
    if (value === null || value === undefined) return '-';
    
    const num = parseFloat(value);
    if (isNaN(num)) return value;
    
    const col = columnName.toLowerCase();
    
    if (/percent|rate|%/.test(col)) {
        return `${num.toFixed(1)}%`;
    }
    
    const isCurrency = (
        (/price|cost|revenue|spend|budget|fee|payment|balance/i.test(col) ||
         /\$|dollar|usd|amount/i.test(col)) &&
        !/count|qty|quantity|num|number/i.test(col)
    );
    
    if (isCurrency) {
        return '$' + num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    
    if (Number.isInteger(num)) {
        return num.toLocaleString();
    }
    
    return num.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function groupBy(arr, key) {
    const result = {};
    arr.forEach(item => {
        const k = item[key] ?? 'N/A';
        if (!result[k]) {
            result[k] = [];
        }
        result[k].push(item);
    });
    return result;
}

function showLoading(show) {
    if (show) {
        elements.loadingOverlay.classList.remove('hidden');
    } else {
        elements.loadingOverlay.classList.add('hidden');
    }
}

// ============================================
// Event Listeners
// ============================================

// Connection form
elements.connectionForm.addEventListener('submit', (e) => {
    e.preventDefault();
    connect(new FormData(e.target));
});

// Disconnect
elements.disconnectBtn.addEventListener('click', disconnect);

// Agent select change - sync with manual input
elements.agentSelect.addEventListener('change', () => {
    elements.semanticModelInput.value = elements.agentSelect.value;
});

// Refresh agents
elements.refreshAgentsBtn.addEventListener('click', loadAgents);

// Query mode toggle
elements.modeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        elements.modeBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.queryMode = btn.dataset.mode;
    });
});

// Run query
elements.runQueryBtn.addEventListener('click', runQuery);

// Keyboard shortcut
elements.queryInput.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        runQuery();
    }
});

// View tabs
elements.tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        elements.tabBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        
        const view = btn.dataset.view;
        elements.treeView.classList.toggle('hidden', view !== 'tree');
        elements.tableView.classList.toggle('hidden', view !== 'table');
    });
});

// Copy SQL
elements.copySqlBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(elements.sqlCode.textContent);
    elements.copySqlBtn.textContent = '✓ Copied';
    setTimeout(() => {
        elements.copySqlBtn.textContent = '📋 Copy';
    }, 2000);
});

// ============================================
// Initialization
// ============================================

document.addEventListener('DOMContentLoaded', initialize);
