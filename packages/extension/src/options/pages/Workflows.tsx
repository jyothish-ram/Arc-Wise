import { useState, useEffect, useCallback } from 'react';
import {
  ReactFlow,
  MiniMap,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  addEdge,
  Connection,
  Edge,
  Node,
} from '@xyflow/react';

interface Workflow {
  id: string;
  name: string;
  description: string;
  trigger: 'manual' | 'schedule';
  scheduleCron?: string;
  steps: string[];
  flowData?: { nodes: Node[]; edges: Edge[] };
}

const DEMO_WORKFLOWS: Workflow[] = [
  {
    id: 'wf-1',
    name: 'Daily ArXiv Scraper',
    description: 'Extracts the top AI papers from ArXiv and summarizes them.',
    trigger: 'schedule',
    scheduleCron: '0 9 * * *',
    steps: [
      'Navigate to https://arxiv.org/list/cs.AI/recent',
      'Extract the titles and abstract links for the first 5 papers',
      'Summarize each abstract',
    ],
  },
];

const initialNodes: Node[] = [
  { id: '1', position: { x: 250, y: 5 }, data: { label: 'Start Trigger (Manual)' }, type: 'input' },
  { id: '2', position: { x: 250, y: 100 }, data: { label: 'Navigate to URL' } },
];
const initialEdges: Edge[] = [{ id: 'e1-2', source: '1', target: '2' }];

export function Workflows() {
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [newWorkflowName, setNewWorkflowName] = useState('');

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  useEffect(() => {
    chrome.storage.local.get('workflows', (result) => {
      if (result.workflows) {
        setWorkflows(result.workflows);
      } else {
        setWorkflows(DEMO_WORKFLOWS);
        chrome.storage.local.set({ workflows: DEMO_WORKFLOWS });
      }
    });
  }, []);

  const onConnect = useCallback(
    (params: Connection | Edge) => setEdges((eds) => addEdge(params, eds)),
    [setEdges]
  );

  const addActionNode = () => {
    const newNode: Node = {
      id: `${Date.now()}`,
      position: { x: 250, y: nodes.length * 100 + 50 },
      data: { label: 'New Action (Click, Extract, etc.)' },
    };
    setNodes((nds) => [...nds, newNode]);
  };

  const handleSave = () => {
    if (!newWorkflowName.trim()) return;

    // Convert flow data to simple steps array for backward compatibility
    const steps = nodes.filter(n => n.id !== '1').map(n => n.data.label as string);

    const newWf: Workflow = {
      id: `wf-${Date.now()}`,
      name: newWorkflowName,
      description: 'Custom Node-based Workflow',
      trigger: 'manual',
      steps: steps.length ? steps : ['Empty Workflow'],
      flowData: { nodes, edges },
    };

    const updated = [...workflows, newWf];
    setWorkflows(updated);
    chrome.storage.local.set({ workflows: updated });

    setNewWorkflowName('');
    setIsCreating(false);
    setNodes(initialNodes);
    setEdges(initialEdges);
  };

  const handleDelete = (id: string) => {
    const updated = workflows.filter((w) => w.id !== id);
    setWorkflows(updated);
    chrome.storage.local.set({ workflows: updated });
  };

  return (
    <div className="aw-page" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <header className="aw-page__header" style={{ flexShrink: 0 }}>
        <h1 className="aw-page__title">Workflows</h1>
        <p className="aw-page__subtitle">Automate multi-step browser tasks using the node builder.</p>
      </header>

      {/* Workflow Builder Full Screen Over-card */}
      {isCreating ? (
        <div className="aw-section aw-glass aw-glass--card" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 600 }}>
          <div className="aw-section__header" style={{ marginBottom: 16 }}>
            <h2 className="aw-section__title">Visual Workflow Builder</h2>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button className="aw-btn aw-btn--ghost aw-btn--sm" onClick={() => setIsCreating(false)}>
                Cancel
              </button>
              <button className="aw-btn aw-btn--primary aw-btn--sm" onClick={handleSave}>
                Save Workflow
              </button>
            </div>
          </div>

          <div className="aw-input-row" style={{ flexDirection: 'column', marginBottom: 16, flexShrink: 0 }}>
            <label className="aw-label">Workflow Name</label>
            <input
              type="text"
              className="aw-input"
              placeholder="e.g., Extract Receipts"
              value={newWorkflowName}
              onChange={(e) => setNewWorkflowName(e.target.value)}
            />
          </div>

          <div style={{ marginBottom: 16, flexShrink: 0 }}>
            <button className="aw-btn aw-btn--secondary aw-btn--sm" onClick={addActionNode}>
              + Add Action Node
            </button>
          </div>

          <div style={{ flex: 1, border: '1px solid var(--aw-border-subtle)', borderRadius: 'var(--aw-radius-md)', overflow: 'hidden', background: 'var(--aw-bg-primary, #fff)' }}>
            {/* React Flow Canvas */}
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              fitView
              attributionPosition="bottom-left"
            >
              <Controls />
              <MiniMap />
              <Background gap={12} size={1} />
            </ReactFlow>
          </div>
        </div>
      ) : (
        <section className="aw-section aw-glass aw-glass--card">
          <div className="aw-section__header">
            <h2 className="aw-section__title">Your Workflows</h2>
            <button className="aw-btn aw-btn--primary aw-btn--sm" onClick={() => setIsCreating(true)}>
              + Create Node Flow
            </button>
          </div>

          <div className="aw-routing-grid">
            {workflows.map((wf) => (
              <div key={wf.id} className="aw-routing-card">
                <div className="aw-routing-card__header" style={{ justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="aw-routing-card__icon" aria-hidden="true">⚡</span>
                    <h3 className="aw-routing-card__title">{wf.name}</h3>
                  </div>
                  <span className="aw-badge">{wf.trigger === 'schedule' ? 'Scheduled' : 'Manual'}</span>
                </div>
                <p className="aw-routing-card__desc">{wf.description}</p>
                
                <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span className="aw-text-xs aw-text--muted" style={{ fontWeight: 500 }}>
                    {wf.flowData ? `NODES (${wf.flowData.nodes.length})` : `STEPS`}
                  </span>
                  <ol style={{ margin: 0, paddingLeft: '16px', fontSize: 'var(--aw-text-xs)', color: 'var(--aw-text-secondary)' }}>
                    {wf.steps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>

                <div style={{ marginTop: 'auto', paddingTop: '16px', display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    className="aw-btn aw-btn--ghost aw-btn--sm aw-btn--danger"
                    onClick={() => handleDelete(wf.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
            {workflows.length === 0 && (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--aw-text-secondary)' }}>
                No workflows yet.
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
