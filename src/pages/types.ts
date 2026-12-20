import type { DocumentSession } from '../documents/session';

export interface PageServices {
  documentSession: DocumentSession;
  onAccessChange: () => void;
}

export interface MountedPage {
  dispose: () => void;
  onLock?: () => void;
}
