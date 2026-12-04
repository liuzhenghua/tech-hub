import { recordUsage } from '../../tool-usage';
recordUsage('markdown', true);
import { mountEditor } from '../shared/editor';
import { mountMarkdownExport } from './export';
import { mountPreviewOutline } from './outline';
import { tool } from './tool';
import { mountPreviewExpansion } from '../shared/panel-expansion';
const root = document.querySelector('main')!;
const disposeOutline = mountPreviewOutline(root);
const dispose = mountEditor(root, tool);
const disposeExpansion = mountPreviewExpansion(root);
const disposeExport = mountMarkdownExport(root);
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    disposeOutline();
    disposeExport();
    disposeExpansion();
    dispose();
  });
