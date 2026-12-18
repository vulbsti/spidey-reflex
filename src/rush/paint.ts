import * as T from 'three';

export function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
export function paint(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
export function facade(id: number) {
  const rand = random(224 + id);
  return paint(512, 2048, (c) => {
    const gradient = c.createLinearGradient(0, 0, 260, 2048);
    gradient.addColorStop(0, ['#273567', '#38457d', '#21346a', '#422869'][id % 4]);
    gradient.addColorStop(0.47, '#101532');
    gradient.addColorStop(1, '#090c25');
    c.fillStyle = gradient;
    c.fillRect(0, 0, 512, 2048);
    const cols = [12, 16, 10, 8][id % 4],
      w = 512 / cols;
    const colors = ['#6abcf9', '#ffb47c', '#8999eb', '#54e4ef', '#c087ed', '#fff5cc'];
    for (let y = 0; y < 2048; y += 40) {
      const lit = rand() > 0.64;
      const tone = rand() > 0.6 ? 1 : id % 4;
      for (let i = 0; i < cols; i++) {
        const x = i * w;
        c.fillStyle = '#09102b';
        c.fillRect(x, y, w, 3);
        c.fillRect(x, y, 3, 40);
        c.globalAlpha = lit ? 0.25 + rand() * 0.52 : rand() ** 5 * 0.91 + 0.04;
        c.fillStyle = colors[rand() > 0.82 ? Math.floor(rand() * 6) : tone];
        c.fillRect(x + 4, y + 4, w - 6, 29);
        c.fillStyle = '#ffffff';
        c.fillRect(x + 4, y + 4, w - 6, 2);
        c.globalAlpha = 1;
        if (rand() < 0.7) {
          c.fillStyle = '#111337aa';
          c.fillRect(x + 4, y + 19 + rand() * 7, w - 6, 9);
          c.fillRect(x + w * 0.33, y + 16, 3, 14);
        }
      }
      c.fillStyle = '#050b27';
      c.fillRect(0, y + 34, 512, 6);
      c.fillStyle = '#6e8ddb66';
      c.fillRect(0, y + 34, 512, 1);
      if (y % 280 === 0 && id % 2 === 0) {
        c.fillStyle = id === 0 ? '#3daaff' : '#ee4897';
        c.fillRect(0, y + 36, 512, 3);
      }
    }
    for (let x = 0; x < 512; x += w * ((id % 3) + 1)) {
      c.fillStyle = '#0e173a';
      c.fillRect(x, 0, 6, 2048);
      c.fillStyle = '#838ece91';
      c.fillRect(x, 0, 2, 2048);
    }
    for (let i = 0; i < 4; i++) {
      const g = c.createLinearGradient(0, i * 512, 512, 512 + i * 512);
      g.addColorStop(0, '#07133500');
      g.addColorStop(0.5, i % 2 ? '#f133a337' : '#3edbff31');
      g.addColorStop(0.51, '#00000000');
      c.fillStyle = g;
      c.fillRect(0, 512 * i, 512, 512);
    }
  });
}
export function poster(id: number) {
  return paint(512, 768, (c) => {
    const neon = ['#fb317a', '#46ecff', '#ffc14a', '#ae65ff', '#37f8c7'][id];
    const g = c.createLinearGradient(0, 0, 300, 768);
    g.addColorStop(0, '#141750');
    g.addColorStop(1, neon);
    c.fillStyle = g;
    c.fillRect(0, 0, 512, 768);
    c.fillStyle = neon;
    for (let i = 0; i < 12; i++) {
      c.beginPath();
      c.arc(250, 298, 240 - i * 17, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = i % 2 ? neon : '#1f1e55';
    }
    c.translate(256, 384);
    c.rotate(-0.17);
    c.fillStyle = '#141339';
    c.fillRect(-340, -55, 680, 164);
    c.fillStyle = 'white';
    c.font = 'italic 1000 155px sans-serif';
    c.textAlign = 'center';
    c.fillText(['PULSE', 'N° 09', 'NYC', 'OSCORP', 'ΔX'][id], 0, 80, 480);
    c.font = 'bold 28px monospace';
    c.fillText(
      ['NEVER STATIC', 'WAVE RADIO', 'ONE CITY', 'ENERGY SYSTEMS', 'FUTURE SYSTEMS'][id],
      0,
      160,
    );
    c.resetTransform();
    for (let y = 0; y < 768; y += 5) {
      c.fillStyle = '#08093755';
      c.fillRect(0, y, 512, 2);
    }
  });
}
export function roofMap() {
  const rand = random(22);
  const map = paint(1024, 1024, (c) => {
    c.fillStyle = '#32385b';
    c.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 45000; i++) {
      c.fillStyle = rand() > 0.5 ? '#00022024' : '#808ac522';
      c.fillRect(rand() * 1024, rand() * 1024, 1 + rand() * 9, rand() * 5);
    }
    for (let y = 0; y < 1024; y += 256) {
      c.fillStyle = '#1b2040';
      c.fillRect(0, y, 1024, 4);
      c.fillRect(y, 0, 4, 1024);
      c.fillStyle = '#7a82ab';
      c.fillRect(0, y + 4, 1024, 1);
      c.fillRect(y + 4, 0, 1, 1024);
      for (let x = 0; x < 1024; x += 256) {
        c.fillStyle = '#121634';
        c.fillRect(x + 10, y + 10, 5, 5);
        c.fillRect(x + 242, y + 242, 5, 5);
      }
    }
    for (let i = 0; i < 28; i++) {
      const x = rand() * 1024,
        y = rand() * 1024;
      c.fillStyle = '#14194748';
      for (let j = 0; j < 20; j++)
        c.fillRect(x + rand() * 86, y + rand() * 50, rand() * 47, rand() * 11);
    }
  });
  map.wrapS = map.wrapT = T.RepeatWrapping;
  return map;
}
export function halo() {
  return paint(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'white');
    g.addColorStop(0.12, '#ffffff99');
    g.addColorStop(0.4, '#ffffff33');
    g.addColorStop(1, '#ffffff00');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}
