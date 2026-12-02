import type { Crop } from '../image-shared/model';

export const fonts = {
  system: ['系统默认', 'system-ui, sans-serif'],
  sans: [
    '黑体 / 无衬线',
    '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
  ],
  serif: ['宋体 / 衬线', 'SimSun, "Songti SC", "Noto Serif CJK SC", serif'],
  kai: ['楷体', 'KaiTi, "Kaiti SC", STKaiti, serif'],
  mono: ['等宽', 'ui-monospace, monospace'],
} as const;

interface TextEdit {
  kind: 'text';
  area: Crop;
  ink: string;
  text: string;
  size: number;
  font: keyof typeof fonts;
  align: CanvasTextAlign;
  weight: number;
}

export type Edit = TextEdit | { kind: 'clear'; area: Crop; background: string };

export function drawEdit(context: CanvasRenderingContext2D, edit: Edit) {
  const { x, y, width, height } = edit.area;
  if (edit.kind === 'clear') {
    context.fillStyle = edit.background;
    context.fillRect(x, y, width, height);
    return;
  }
  context.save();
  context.beginPath();
  context.rect(x, y, width, height);
  context.clip();
  context.fillStyle = edit.ink;
  context.font = `${edit.weight} ${edit.size}px ${fonts[edit.font][1]}`;
  context.textBaseline = 'middle';
  context.textAlign = edit.align;
  const padding = Math.min(2, width / 4);
  const anchor = { left: padding, center: width / 2, right: width - padding };
  const offset = anchor[edit.align as keyof typeof anchor] ?? padding;
  context.fillText(edit.text, x + offset, y + height / 2, width - 2 * padding);
  context.restore();
}

export function colorAt(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
) {
  const { width, height } = context.canvas;
  const { data } = context.getImageData(
    Math.min(x, width - 1),
    Math.min(y, height - 1),
    1,
    1,
  );
  return (
    '#' +
    Array.from(data.slice(0, 3), (value) =>
      Math.round(255 - (255 - value) * (data[3] / 255))
        .toString(16)
        .padStart(2, '0'),
    ).join('')
  );
}

export function estimateBackground(
  context: CanvasRenderingContext2D,
  area: Crop,
) {
  const { x, y, width, height } = area;
  const right = x + width - 1;
  const bottom = y + height - 1;
  const groups = new Map<number, { color: string; count: number }>();
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    const across = x + Math.round((width - 1) * fraction);
    const down = y + Math.round((height - 1) * fraction);
    for (const [px, py] of [
      [across, y],
      [across, bottom],
      [x, down],
      [right, down],
    ]) {
      const color = colorAt(context, px, py);
      const rgb = Number.parseInt(color.slice(1), 16);
      const bucket = rgb & 0xf0f0f0;
      const group = groups.get(bucket);
      if (group) group.count++;
      else groups.set(bucket, { color, count: 1 });
    }
  }
  return [...groups.values()].sort((a, b) => b.count - a.count)[0].color;
}

export function exampleImage() {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 280;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 640, 280);
  context.fillStyle = '#eaf2ec';
  context.fillRect(0, 0, 640, 74);
  context.fillStyle = '#244637';
  context.font = '600 24px system-ui';
  context.fillText('周五读书会', 36, 46);
  context.fillStyle = '#18232c';
  context.font = '24px system-ui';
  context.fillText('时间　下午 3:00', 36, 136);
  context.fillText('地点　二楼会议室', 36, 190);
  context.fillStyle = '#547061';
  context.font = '17px system-ui';
  context.fillText('试着清除「下午 3:00」，再添加新的时间。', 36, 246);
  const png = atob(canvas.toDataURL('image/png').split(',')[1]);
  return new File(
    [Uint8Array.from(png, (char) => char.charCodeAt(0))],
    '读书会示例.png',
    {
      type: 'image/png',
    },
  );
}
