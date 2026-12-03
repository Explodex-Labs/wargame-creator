import type JSZip from 'jszip';
import { Story, StoryNode } from '../types';
import { resizeBase64Image } from './geminiService';

const MAX_CHUNK_CHAR_SIZE = 12_000_000;
const MAX_NODES_PER_CHUNK = 350;
const MAX_INLINE_JSON_SIZE = 2_000_000;

export interface CampaignExportDetails {
  nodeCount: number;
  chunksCount: number;
  estimatedJsonSize: number;
  embeddedMediaBytes: number;
}

interface CampaignChunk {
  index: number;
  story: Story;
  fileName: string;
}

interface SaveFileWritable {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(reason?: unknown): Promise<void>;
}

interface SaveFileHandle {
  createWritable(): Promise<SaveFileWritable>;
}

interface SaveFilePickerOptions {
  suggestedName: string;
  types: Array<{ description: string; accept: Record<string, string[]> }>;
}

type SaveFilePickerWindow = Window & {
  showSaveFilePicker?: (options: SaveFilePickerOptions) => Promise<SaveFileHandle>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStoryNode(value: unknown, id: string): value is StoryNode {
  if (!isRecord(value)) return false;
  if (
    value.id !== id ||
    typeof value.title !== 'string' ||
    typeof value.content !== 'string' ||
    !Array.isArray(value.choices) ||
    (value.isAiGenerated !== undefined && typeof value.isAiGenerated !== 'boolean') ||
    (value.imageUrl !== undefined && typeof value.imageUrl !== 'string') ||
    (value.audioUrl !== undefined && typeof value.audioUrl !== 'string') ||
    (value.audioSpeed !== undefined && typeof value.audioSpeed !== 'number')
  ) {
    return false;
  }

  return value.choices.every(choice =>
    isRecord(choice) &&
    typeof choice.id === 'string' &&
    typeof choice.text === 'string' &&
    typeof choice.targetNodeId === 'string'
  );
}

function parseCampaignChunk(value: unknown, fileName: string): Story & { _chunk?: { index?: number } } {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.startNodeId !== 'string' ||
    !isRecord(value.nodes)
  ) {
    throw new Error(`${fileName} is not a valid campaign data file.`);
  }

  for (const [id, node] of Object.entries(value.nodes)) {
    if (!isStoryNode(node, id)) {
      throw new Error(`${fileName} contains an invalid scene (${id}).`);
    }
  }

  const chunk = value._chunk;
  const chunkIndex = isRecord(chunk) && Number.isInteger(chunk.index) && Number(chunk.index) > 0
    ? Number(chunk.index)
    : undefined;

  return {
    ...value,
    _chunk: chunkIndex ? { index: chunkIndex } : undefined,
  } as Story & { _chunk?: { index?: number } };
}

function estimateNodeJsonSize(node: StoryNode): number {
  return 500 +
    node.content.length +
    node.title.length +
    (node.imageUrl?.length || 0) +
    (node.audioUrl?.length || 0) +
    JSON.stringify(node.choices).length;
}

function getMediaPayloadSize(url?: string): number {
  if (!url?.startsWith('data:')) return 0;
  const commaIndex = url.indexOf(',');
  if (commaIndex < 0) return url.length;
  if (!url.slice(0, commaIndex).includes(';base64')) return url.length - commaIndex - 1;

  const encodedLength = url.length - commaIndex - 1;
  const padding = url.endsWith('==') ? 2 : url.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor(encodedLength * 3 / 4) - padding);
}

export function getCampaignExportDetails(story: Story): CampaignExportDetails {
  let chunksCount = 0;
  let currentChunkSize = 0;
  let currentChunkNodeCount = 0;
  let estimatedJsonSize = 100 + story.id.length + story.name.length + story.startNodeId.length;
  let embeddedMediaBytes = 0;

  if (story.imageStyle) estimatedJsonSize += story.imageStyle.length;

  for (const node of Object.values(story.nodes)) {
    const nodeSize = estimateNodeJsonSize(node);
    if (
      currentChunkNodeCount > 0 &&
      (currentChunkSize + nodeSize > MAX_CHUNK_CHAR_SIZE || currentChunkNodeCount >= MAX_NODES_PER_CHUNK)
    ) {
      chunksCount++;
      currentChunkSize = 0;
      currentChunkNodeCount = 0;
    }

    currentChunkSize += nodeSize;
    currentChunkNodeCount++;
    estimatedJsonSize += nodeSize;
    embeddedMediaBytes += getMediaPayloadSize(node.imageUrl) + getMediaPayloadSize(node.audioUrl);
  }

  if (currentChunkNodeCount > 0) chunksCount++;

  return {
    nodeCount: Object.keys(story.nodes).length,
    chunksCount,
    estimatedJsonSize,
    embeddedMediaBytes,
  };
}

function createNodeChunks(nodes: Record<string, StoryNode>): Array<Record<string, StoryNode>> {
  const chunks: Array<Record<string, StoryNode>> = [];
  let entries: Array<[string, StoryNode]> = [];
  let currentChunkSize = 0;

  for (const [id, node] of Object.entries(nodes)) {
    const nodeSize = estimateNodeJsonSize(node);
    if (
      entries.length > 0 &&
      (currentChunkSize + nodeSize > MAX_CHUNK_CHAR_SIZE || entries.length >= MAX_NODES_PER_CHUNK)
    ) {
      chunks.push(Object.fromEntries(entries));
      entries = [];
      currentChunkSize = 0;
    }
    entries.push([id, node]);
    currentChunkSize += nodeSize;
  }

  if (entries.length > 0) chunks.push(Object.fromEntries(entries));
  return chunks;
}

function getSafeExportName(name: string): string {
  return name.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_') || 'Campaign';
}

function createChunkBytes(
  story: Story,
  nodes: Record<string, StoryNode>,
  index: number,
  total: number,
  nodeCount: number
): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({
    ...story,
    nodes,
    _chunk: { index, total, nodeCount },
  }));
}

async function streamZipToFile(
  zip: JSZip,
  fileHandle: SaveFileHandle,
  onProgress: (progress: number) => void
): Promise<void> {
  const writable = await fileHandle.createWritable();
  try {
    await new Promise<void>((resolve, reject) => {
      const stream = zip.generateInternalStream<"uint8array">({
        type: 'uint8array',
        streamFiles: true,
        compression: 'STORE',
      });
      let failed = false;
      const fail = (error: Error) => {
        if (failed) return;
        failed = true;
        reject(error);
      };

      stream
        .on('data', (chunk, metadata) => {
          onProgress(metadata.percent);
          stream.pause();
          void writable.write(chunk).then(
            () => {
              if (!failed) stream.resume();
            },
            fail
          );
        })
        .on('error', fail)
        .on('end', () => {
          if (failed) return;
          void writable.close().then(resolve, fail);
        });

      stream.resume();
    });
  } catch (error) {
    await writable.abort(error);
    throw error;
  }
}

export async function exportCampaign(
  story: Story,
  exportName: string,
  onProgress: (progress: number) => void
): Promise<void> {
  const entries = Object.entries(story.nodes);
  if (entries.length === 0) {
    throw new Error('An empty campaign cannot be exported.');
  }

  const safeName = getSafeExportName(exportName);
  const chunks = createNodeChunks(story.nodes);

  if (chunks.length === 1) {
    const json = JSON.stringify(story, null, 2);
    if (json.length < MAX_INLINE_JSON_SIZE) {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${safeName}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onProgress(100);
      return;
    }
  }

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (let index = 0; index < chunks.length; index++) {
    const fileName = `Part_${index + 1}_of_${chunks.length}.json`;
    zip.file(fileName, createChunkBytes(story, chunks[index], index + 1, chunks.length, entries.length), { binary: true });
    onProgress(Math.round(((index + 1) / chunks.length) * 10));
  }

  const zipName = `${safeName}.zip`;
  const pickerWindow = window as SaveFilePickerWindow;
  const fileHandle = pickerWindow.showSaveFilePicker
    ? await pickerWindow.showSaveFilePicker({
        suggestedName: zipName,
        types: [{ description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } }],
      })
    : undefined;

  const reportZipProgress = (progress: number) => onProgress(10 + Math.round(progress * 0.9));
  if (fileHandle) {
    await streamZipToFile(zip, fileHandle, reportZipProgress);
    return;
  }

  const blob = await zip.generateAsync(
    { type: 'blob', streamFiles: true, compression: 'STORE' },
    metadata => reportZipProgress(metadata.percent)
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = zipName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  onProgress(100);
}

function extractChunkIndex(fileName: string, fallbackIndex: number): number {
  const match = fileName.match(/Part_(\d+)/i) || fileName.match(/(\d+)/);
  return match ? Number.parseInt(match[1], 10) : fallbackIndex;
}

async function parseJsonFile(file: File, fallbackIndex: number): Promise<CampaignChunk> {
  const text = await file.text();
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`${file.name} does not contain valid JSON.`);
  }

  const story = parseCampaignChunk(value, file.name);
  return {
    index: story._chunk?.index || extractChunkIndex(file.name, fallbackIndex),
    story,
    fileName: file.name,
  };
}

export async function importCampaignFiles(files: File[]): Promise<Story> {
  if (files.length === 0) throw new Error('Select one or more campaign files to import.');

  const chunks: CampaignChunk[] = [];
  const sortedFiles = [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  );

  for (let fileIndex = 0; fileIndex < sortedFiles.length; fileIndex++) {
    const file = sortedFiles[fileIndex];
    if (file.name.toLowerCase().endsWith('.zip') || file.type.includes('zip')) {
      const { default: JSZip } = await import('jszip');
      const zip = await JSZip.loadAsync(file);
      const jsonFiles = Object.keys(zip.files)
        .filter(fileName => !zip.files[fileName].dir && !fileName.startsWith('__MACOSX/') && fileName.toLowerCase().endsWith('.json'))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

      if (jsonFiles.length === 0) throw new Error(`${file.name} does not contain campaign JSON files.`);
      for (let entryIndex = 0; entryIndex < jsonFiles.length; entryIndex++) {
        const fileName = jsonFiles[entryIndex];
        const entry = zip.files[fileName];
        const virtualFile = new File([await entry.async('blob')], fileName, { type: 'application/json' });
        chunks.push(await parseJsonFile(virtualFile, entryIndex + 1));
      }
    } else if (file.name.toLowerCase().endsWith('.json') || file.type.includes('json')) {
      chunks.push(await parseJsonFile(file, fileIndex + 1));
    } else {
      throw new Error(`${file.name} is not a supported campaign file. Choose JSON or ZIP.`);
    }
  }

  chunks.sort((a, b) => a.index - b.index || a.fileName.localeCompare(b.fileName));
  const baseChunk = chunks.find(chunk => chunk.story.nodes[chunk.story.startNodeId]) || chunks[0];
  const mergedNodes = Object.create(null) as Record<string, StoryNode>;

  for (const { story } of chunks) {
    for (const [id, node] of Object.entries(story.nodes)) {
      const imageUrl = node.imageUrl?.startsWith('data:image')
        ? await resizeBase64Image(node.imageUrl, 800)
        : node.imageUrl;
      mergedNodes[id] = { ...node, imageUrl };
    }
  }

  if (!mergedNodes[baseChunk.story.startNodeId]) {
    throw new Error('The imported campaign is missing its starting scene.');
  }

  const mergedStory: Story = {
    ...baseChunk.story,
    nodes: mergedNodes,
  };
  delete (mergedStory as Story & { _chunk?: unknown })._chunk;
  return mergedStory;
}
