import Phaser from 'phaser';
import '@fontsource/alfa-slab-one/latin-400.css';
import '@fontsource/zilla-slab/latin-400.css';
import '@fontsource/zilla-slab/latin-600.css';
import '@fontsource/zilla-slab/latin-700.css';
import './ui/style.css';
import { loadCommon } from './art/textures';
import { BoardScene } from './scenes/BoardScene';
import { TitleScene } from './scenes/TitleScene';
import { App } from './ui/app';

/** Sharp on high-density screens, but never more than 2× to keep the frame rate up. */
const density = (): number => Math.min(2, window.devicePixelRatio || 1);

/** All panels are laid out for 1280×720 and scale with the window. */
function scaleUi(): void {
  const u = Math.max(0.55, Math.min(innerWidth / 1280, innerHeight / 720));
  document.documentElement.style.fontSize = `${16 * u}px`;
}

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'stage',
  width: innerWidth * density(),
  height: innerHeight * density(),
  backgroundColor: '#2a1a10',
  scale: { mode: Phaser.Scale.NONE, zoom: 1 / density() },
  render: { mipmapFilter: 'LINEAR_MIPMAP_LINEAR', antialias: true },
  audio: { noAudio: true },
  input: { keyboard: false },
  banner: false,
  scene: [],
});

game.events.once(Phaser.Core.Events.READY, async () => {
  game.registry.set('dpr', density());
  scaleUi();
  await Promise.all([loadCommon(game.textures), document.fonts.load('700 16px "Zilla Slab"'), document.fonts.load('16px "Alfa Slab One"')]);
  game.scene.add('BoardScene', BoardScene);
  game.scene.add('TitleScene', TitleScene);
  const app = new App(game);
  document.body.classList.add('ready');
  Object.assign(window, { oilBaron: app });

  let timer = 0;
  const resize = (): void => {
    scaleUi();
    game.registry.set('dpr', density());
    game.scale.setZoom(1 / density());
    game.scale.resize(innerWidth * density(), innerHeight * density());
    app.resize();
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (game.scene.isActive('TitleScene')) game.scene.getScene('TitleScene').scene.restart();
      app.resize();
    }, 160);
  };
  addEventListener('resize', resize);
});
