import { getDocumentPath } from '../common/documentPath';
import { createElement } from './utils';
import { t, tf } from './i18n';

interface InvokeFn {
  (cmd: string, args?: Record<string, unknown>): Promise<unknown>;
}

export interface GraphNodeData {
  id: string;
  label: string;
  relativePath: string;
  kind: 'note' | 'tag';
  inDegree: number;
  outDegree: number;
  tags: string[];
}

export interface GraphEdgeData {
  source: string;
  target: string;
  kind: 'link' | 'tag';
}

export interface WorkspaceGraphData {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
}

interface SimNode extends GraphNodeData {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

function invoke(): InvokeFn | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: InvokeFn } }).__TAURI_INTERNALS__?.invoke;
}

function currentFolderPath(): string | null {
  return (window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath ?? null;
}

export interface GraphModalController {
  readonly element: HTMLElement;
  close(): void;
  focus(): void;
}

export function createGraphModal(
  onClose: () => void,
  initialMode: 'workspace' | 'local' = 'workspace',
): GraphModalController {
  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-graph-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-modal-dialog markedit-graph-dialog', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', t('Knowledge Graph'));

  const header = createElement('div', 'markedit-chrome-modal-header markedit-graph-header', dialog);
  createElement('h2', 'markedit-chrome-modal-title', header, t('Knowledge Graph'));

  const closeBtn = createElement('button', 'markedit-chrome-close-button', header, '✕') as HTMLButtonElement;
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', t('Close'));

  const controls = createElement('div', 'markedit-graph-controls', dialog);
  const modeSelect = createElement('select', 'markedit-chrome-select markedit-graph-mode', controls) as HTMLSelectElement;
  for (const [val, label] of [
    ['workspace', 'Workspace Graph'],
    ['local-1', 'Local Graph (1-Hop)'],
    ['local-2', 'Local Graph (2-Hop)'],
  ] as const) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = t(label);
    modeSelect.appendChild(opt);
  }
  modeSelect.value = initialMode === 'local' ? 'local-1' : 'workspace';

  const searchInput = createElement('input', 'markedit-chrome-input markedit-graph-search', controls) as HTMLInputElement;
  searchInput.type = 'search';
  searchInput.placeholder = t('Filter nodes or #tags…');

  const tagsLabel = createElement('label', 'markedit-graph-toggle', controls);
  const tagsCheckbox = document.createElement('input');
  tagsCheckbox.type = 'checkbox';
  tagsCheckbox.checked = true;
  tagsLabel.appendChild(tagsCheckbox);
  tagsLabel.appendChild(document.createTextNode(t(' #tags')));

  const orphansLabel = createElement('label', 'markedit-graph-toggle', controls);
  const orphansCheckbox = document.createElement('input');
  orphansCheckbox.type = 'checkbox';
  orphansCheckbox.checked = true;
  orphansLabel.appendChild(orphansCheckbox);
  orphansLabel.appendChild(document.createTextNode(t(' Orphans')));

  const statsEl = createElement('span', 'markedit-graph-stats', controls, '');

  const stage = createElement('div', 'markedit-graph-stage', dialog);
  const canvas = createElement('canvas', 'markedit-graph-canvas', stage) as HTMLCanvasElement;
  const emptyEl = createElement('div', 'markedit-graph-empty', stage);
  const tooltipEl = createElement('div', 'markedit-graph-tooltip', stage);
  tooltipEl.style.display = 'none';

  let disposed = false;
  let rafId: number | null = null;
  let simNodes: SimNode[] = [];
  let simEdges: GraphEdgeData[] = [];
  let nodeById = new Map<string, SimNode>();
  let hoveredId: string | null = null;
  let draggedNode: SimNode | null = null;
  let isPanning = false;
  let panStartX = 0;
  let panStartY = 0;
  let dragDistance = 0;
  let offsetX = 0;
  let offsetY = 0;
  let zoom = 1;
  let ticksRemaining = 0;

  const close = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    backdrop.remove();
    onClose();
  };

  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('mousedown', event => {
    if (event.target === backdrop) {
      close();
    }
  });

  const screenToWorld = (sx: number, sy: number) => {
    const rect = canvas.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    return {
      x: (sx - cx - offsetX) / zoom,
      y: (sy - cy - offsetY) / zoom,
    };
  };

  const findNodeAt = (sx: number, sy: number): SimNode | null => {
    const { x, y } = screenToWorld(sx, sy);
    for (let i = simNodes.length - 1; i >= 0; i -= 1) {
      const n = simNodes[i];
      const dx = x - n.x;
      const dy = y - n.y;
      if (dx * dx + dy * dy <= (n.radius + 5) * (n.radius + 5)) {
        return n;
      }
    }
    return null;
  };

  const stepPhysics = () => {
    const count = simNodes.length;
    if (count === 0) {
      return;
    }
    // Repulsion between all pairs (capped for large workspaces)
    for (let i = 0; i < count; i += 1) {
      const a = simNodes[i];
      for (let j = i + 1; j < count; j += 1) {
        const b = simNodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const distSq = dx * dx + dy * dy + 0.01;
        if (distSq > 90000) {
          continue;
        }
        const dist = Math.sqrt(distSq);
        const force = 1600 / distSq;
        dx = (dx / dist) * force;
        dy = (dy / dist) * force;
        if (a !== draggedNode) {
          a.vx -= dx;
          a.vy -= dy;
        }
        if (b !== draggedNode) {
          b.vx += dx;
          b.vy += dy;
        }
      }
    }

    // Spring attraction along edges
    for (const edge of simEdges) {
      const src = nodeById.get(edge.source);
      const dst = nodeById.get(edge.target);
      if (src === undefined || dst === undefined) {
        continue;
      }
      const dx = dst.x - src.x;
      const dy = dst.y - src.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const targetLen = edge.kind === 'tag' ? 95 : 120;
      const force = (dist - targetLen) * 0.04;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      if (src !== draggedNode) {
        src.vx += fx;
        src.vy += fy;
      }
      if (dst !== draggedNode) {
        dst.vx -= fx;
        dst.vy -= fy;
      }
    }

    // Center pull + damping
    for (const n of simNodes) {
      if (n === draggedNode) {
        n.vx = 0;
        n.vy = 0;
        continue;
      }
      n.vx = (n.vx - n.x * 0.012) * 0.82;
      n.vy = (n.vy - n.y * 0.012) * 0.82;
      n.x += n.vx;
      n.y += n.vy;
    }
  };

  const renderCanvas = () => {
    if (disposed) {
      return;
    }
    const rect = stage.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect.width || 720));
    const height = Math.max(240, Math.floor(rect.height || 460));
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return;
    }

    if (ticksRemaining > 0 || draggedNode !== null) {
      stepPhysics();
      if (ticksRemaining > 0) {
        ticksRemaining -= 1;
      }
    }

    const style = getComputedStyle(dialog);
    const accent = style.getPropertyValue('--chrome-accent').trim() || '#0969da';
    const fg = style.getPropertyValue('--chrome-text').trim()
      || style.getPropertyValue('--chrome-fg').trim()
      || '#24292f';
    const border = style.getPropertyValue('--chrome-border').trim() || '#d0d7de';
    const activePath = getDocumentPath();
    const query = searchInput.value.trim().toLowerCase();

    const activeNeighbors = new Set<string>();
    if (hoveredId !== null) {
      activeNeighbors.add(hoveredId);
      for (const edge of simEdges) {
        if (edge.source === hoveredId) activeNeighbors.add(edge.target);
        if (edge.target === hoveredId) activeNeighbors.add(edge.source);
      }
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);
    ctx.translate(width / 2 + offsetX, height / 2 + offsetY);
    ctx.scale(zoom, zoom);

    // Draw edges
    for (const edge of simEdges) {
      const src = nodeById.get(edge.source);
      const dst = nodeById.get(edge.target);
      if (src === undefined || dst === undefined) {
        continue;
      }
      const highlighted = hoveredId !== null && (edge.source === hoveredId || edge.target === hoveredId);
      ctx.beginPath();
      ctx.moveTo(src.x, src.y);
      ctx.lineTo(dst.x, dst.y);
      ctx.lineWidth = highlighted ? 1.8 / zoom : 1 / zoom;
      ctx.strokeStyle = highlighted ? accent : border;
      ctx.globalAlpha = hoveredId !== null && !highlighted ? 0.16 : (edge.kind === 'tag' ? 0.45 : 0.72);
      if (edge.kind === 'tag') {
        ctx.setLineDash([4 / zoom, 3 / zoom]);
      } else {
        ctx.setLineDash([]);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Draw nodes + labels
    for (const node of simNodes) {
      const matchesQuery = query === '' || node.label.toLowerCase().includes(query) || node.tags.some(t => t.toLowerCase().includes(query));
      const inHoverNeighborhood = hoveredId === null || activeNeighbors.has(node.id);
      const isCurrent = activePath !== null && node.id === activePath;
      ctx.globalAlpha = !matchesQuery ? 0.18 : (inHoverNeighborhood ? 1 : 0.22);

      ctx.beginPath();
      ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
      if (node.kind === 'tag') {
        ctx.fillStyle = border;
      } else if (isCurrent || node.id === hoveredId) {
        ctx.fillStyle = accent;
      } else {
        ctx.fillStyle = fg;
      }
      ctx.fill();

      if (isCurrent) {
        ctx.lineWidth = 2.5 / zoom;
        ctx.strokeStyle = accent;
        ctx.stroke();
      }

      if (zoom >= 0.55 || node.id === hoveredId || isCurrent || (query !== '' && matchesQuery)) {
        ctx.font = `${Math.max(10, 11 / Math.min(zoom, 1.3))}px system-ui, sans-serif`;
        ctx.fillStyle = fg;
        ctx.textAlign = 'center';
        ctx.fillText(node.label, node.x, node.y + node.radius + 12 / Math.max(zoom, 0.8));
      }
    }

    ctx.restore();

    if (ticksRemaining > 0 || draggedNode !== null || isPanning) {
      rafId = requestAnimationFrame(renderCanvas);
    } else {
      rafId = null;
    }
  };

  const ensureLoop = () => {
    if (rafId === null && !disposed) {
      rafId = requestAnimationFrame(renderCanvas);
    }
  };

  const loadGraph = async () => {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv === undefined || folder === null) {
      simNodes = [];
      simEdges = [];
      emptyEl.textContent = t('Open a folder to visualize note links and #tags.');
      emptyEl.style.display = 'flex';
      statsEl.textContent = '';
      renderCanvas();
      return;
    }

    const mode = modeSelect.value;
    const centerPath = mode.startsWith('local-') ? getDocumentPath() : null;
    const depth = mode === 'local-2' ? 2 : 1;

    try {
      const raw = await inv('workspace_graph', {
        folder,
        centerPath,
        depth,
        includeTags: tagsCheckbox.checked,
      }) as WorkspaceGraphData;

      let nodes = raw.nodes;
      let edges = raw.edges;

      if (!orphansCheckbox.checked) {
        const connected = new Set<string>();
        for (const e of edges) {
          connected.add(e.source);
          connected.add(e.target);
        }
        nodes = nodes.filter(n => connected.has(n.id) || n.id === getDocumentPath());
      }

      const validIds = new Set(nodes.map(n => n.id));
      edges = edges.filter(e => validIds.has(e.source) && validIds.has(e.target));

      const total = Math.max(1, nodes.length);
      simNodes = nodes.map((n, idx) => {
        const angle = (idx / total) * Math.PI * 2;
        const spread = n.kind === 'tag' ? 180 : 120;
        return {
          ...n,
          x: Math.cos(angle) * spread,
          y: Math.sin(angle) * spread,
          vx: 0,
          vy: 0,
          radius: Math.min(15, (n.kind === 'tag' ? 5 : 6) + Math.sqrt(n.inDegree + n.outDegree) * 1.8),
        };
      });
      simEdges = edges;
      nodeById = new Map(simNodes.map(n => [n.id, n]));
      ticksRemaining = 160;
      offsetX = 0;
      offsetY = 0;
      zoom = 1;

      const noteCount = simNodes.filter(n => n.kind === 'note').length;
      statsEl.textContent = tf('{count} notes · {links} links', { count: noteCount, links: simEdges.length });

      if (simNodes.length === 0) {
        emptyEl.textContent = t('No notes match the current graph filter.');
        emptyEl.style.display = 'flex';
      } else {
        emptyEl.style.display = 'none';
      }
      ensureLoop();
    } catch (error) {
      emptyEl.textContent = tf('Failed to load graph: {error}', { error: String(error) });
      emptyEl.style.display = 'flex';
    }
  };

  canvas.addEventListener('mousedown', event => {
    const rect = canvas.getBoundingClientRect();
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;
    const hit = findNodeAt(sx, sy);
    dragDistance = 0;
    panStartX = event.clientX;
    panStartY = event.clientY;
    if (hit !== null) {
      draggedNode = hit;
      ticksRemaining = Math.max(ticksRemaining, 40);
    } else {
      isPanning = true;
    }
    ensureLoop();
  });

  canvas.addEventListener('mousemove', event => {
    const rect = canvas.getBoundingClientRect();
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;

    if (draggedNode !== null) {
      dragDistance += Math.hypot(event.clientX - panStartX, event.clientY - panStartY);
      panStartX = event.clientX;
      panStartY = event.clientY;
      const world = screenToWorld(sx, sy);
      draggedNode.x = world.x;
      draggedNode.y = world.y;
      ticksRemaining = Math.max(ticksRemaining, 30);
      ensureLoop();
      return;
    }

    if (isPanning) {
      const dx = event.clientX - panStartX;
      const dy = event.clientY - panStartY;
      dragDistance += Math.hypot(dx, dy);
      offsetX += dx;
      offsetY += dy;
      panStartX = event.clientX;
      panStartY = event.clientY;
      ensureLoop();
      return;
    }

    const hit = findNodeAt(sx, sy);
    const nextHover = hit?.id ?? null;
    if (nextHover !== hoveredId) {
      hoveredId = nextHover;
      canvas.style.cursor = hit !== null ? 'pointer' : 'grab';
      if (hit !== null) {
        tooltipEl.textContent = hit.kind === 'tag'
          ? `${hit.label} (${hit.inDegree} notes)`
          : `${hit.relativePath || hit.label} (in: ${hit.inDegree}, out: ${hit.outDegree})`;
        tooltipEl.style.display = 'block';
      } else {
        tooltipEl.style.display = 'none';
      }
      renderCanvas();
    }
  });

  const endPointer = async (event: MouseEvent) => {
    const clickedNode = draggedNode;
    const wasClick = dragDistance < 5;
    draggedNode = null;
    isPanning = false;
    if (!wasClick || clickedNode === null) {
      return;
    }
    if (clickedNode.kind === 'tag') {
      searchInput.value = clickedNode.label;
      renderCanvas();
      return;
    }
    const inv = invoke();
    if (inv !== undefined) {
      try {
        await inv('open_document', { path: clickedNode.id });
        close();
      } catch (error) {
        console.error('[MarkEdit] Failed to open graph note:', error);
      }
    }
    void event;
  };

  canvas.addEventListener('mouseup', event => {
    void endPointer(event);
  });

  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.1 : 0.9;
    zoom = Math.max(0.25, Math.min(3.5, zoom * factor));
    renderCanvas();
  }, { passive: false });

  modeSelect.addEventListener('change', () => { void loadGraph(); });
  tagsCheckbox.addEventListener('change', () => { void loadGraph(); });
  orphansCheckbox.addEventListener('change', () => { void loadGraph(); });
  searchInput.addEventListener('input', () => renderCanvas());

  void loadGraph();

  return {
    element: backdrop,
    close,
    focus: () => searchInput.focus(),
  };
}
