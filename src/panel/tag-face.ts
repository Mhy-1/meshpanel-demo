/** What is written on a paper tag, by hand. */
export function drawTag(lines: readonly [string, string], w: number, h: number, rtl: boolean) {
  const scale = 420;
  const made = document.createElement('canvas');
  made.width = Math.round(w * scale);
  made.height = Math.round(h * scale);
  const pen = made.getContext('2d')!;
  pen.scale(scale, scale);
  pen.fillStyle = '#fffaf0';
  pen.fillRect(0, 0, w, h);
  pen.strokeStyle = '#d9481c';
  pen.lineWidth = 0.03;
  pen.beginPath();
  pen.arc(w / 2, 0.09, 0.058, 0, Math.PI * 2);
  pen.stroke();
  pen.fillStyle = '#1c1512';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.direction = rtl ? 'rtl' : 'ltr';
  const shown = lines.filter(Boolean);
  const font = (size: number) => `600 ${size}px "Panel Hand"`;
  pen.font = font(1);
  const size = Math.min(0.36, (w * 0.82) / Math.max(...shown.map((line) => pen.measureText(line).width)));
  pen.font = font(size);
  const middle = 0.16 + (h - 0.16) / 2;
  shown.forEach((line, i) => {
    pen.save();
    pen.translate(w / 2, middle + (i - (shown.length - 1) / 2) * size * 0.98);
    pen.rotate(-0.05);
    pen.fillText(line, 0, 0);
    pen.restore();
  });
  return made;
}
