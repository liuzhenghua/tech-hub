import { Marked, type MarkedExtension } from 'marked';

export const chineseStrong: MarkedExtension = {
  hooks: {
    emStrongMask(source) {
      // Only mask the closing bracket for delimiter detection. Keep token offsets
      // and the original text intact when Chinese prose follows a bold term.
      return source.replace(/[）)](?=\*\*\p{Script=Han})/gu, 'x');
    },
  },
};

export const markdownParser = new Marked(chineseStrong);
