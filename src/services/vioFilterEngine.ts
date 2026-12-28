import {
  buildCssFilterFromAdjustments,
  isFilterConfigNeutral,
  resolveFilterUniforms,
  ResolvedFilterUniforms,
  VideoFilterAdjustments,
} from '../types/videoFilters';

const VERTEX_SHADER_SRC = `
attribute vec2 a_position;
attribute vec2 a_texCoord;
varying vec2 v_texCoord;
uniform float u_mirror;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
  float tx = u_mirror > 0.5 ? (1.0 - a_texCoord.x) : a_texCoord.x;
  v_texCoord = vec2(tx, 1.0 - a_texCoord.y);
}
`;

// Single-pass GPU fragment shader implementing:
// - Edge-preserving skin smoothing (fast bilateral approximation)
// - Face midtone lift & clarity enhancement
// - Brightness, contrast, saturation, temperature (cool/warm Kelvin shift), hue rotate, sepia, grayscale
// - Portrait radial depth-of-field background blur (baked right into the frame)
// - Subtle vignette & animated film grain
const FRAGMENT_SHADER_SRC = `
precision mediump float;
varying vec2 v_texCoord;

uniform sampler2D u_texture;
uniform vec2 u_texelSize;
uniform float u_brightness;
uniform float u_contrast;
uniform float u_saturation;
uniform float u_temperature;
uniform float u_sepia;
uniform float u_grayscale;
uniform float u_hueCos;
uniform float u_hueSin;
uniform float u_beauty;
uniform float u_faceEnhance;
uniform float u_bgBlur;
uniform float u_vignette;
uniform float u_grain;
uniform float u_time;

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

// Fast bilateral-style smoothing so edges/eyes stay sharp while skin noise softens
vec3 applyBeautySmooth(vec2 uv, vec3 center, float amount) {
  if (amount <= 0.01) return center;
  vec2 stepUv = u_texelSize * (1.2 + amount * 1.4);
  vec3 sum = center * 2.0;
  float totalW = 2.0;
  float threshold = 0.08 + amount * 0.12;

  vec2 offsets[8];
  offsets[0] = vec2(-1.0,  0.0);
  offsets[1] = vec2( 1.0,  0.0);
  offsets[2] = vec2( 0.0, -1.0);
  offsets[3] = vec2( 0.0,  1.0);
  offsets[4] = vec2(-1.0, -1.0);
  offsets[5] = vec2( 1.0, -1.0);
  offsets[6] = vec2(-1.0,  1.0);
  offsets[7] = vec2( 1.0,  1.0);

  for (int i = 0; i < 8; i++) {
    vec3 sampleCol = texture2D(u_texture, clamp(uv + offsets[i] * stepUv, 0.0, 1.0)).rgb;
    float diff = length(sampleCol - center);
    float w = smoothstep(threshold, 0.0, diff);
    sum += sampleCol * w;
    totalW += w;
  }
  vec3 smoothed = sum / max(totalW, 0.001);
  return mix(center, smoothed, amount * 0.85);
}

// Lightweight portrait background blur blended outside a soft centered ellipse
vec3 applyPortraitBgBlur(vec2 uv, vec3 sharpCol, float amount) {
  if (amount <= 0.01) return sharpCol;
  vec2 centered = (uv - vec2(0.5, 0.44)) * vec2(1.45, 1.05);
  float dist = length(centered);
  float mask = smoothstep(0.36, 0.72, dist) * amount;
  if (mask <= 0.01) return sharpCol;

  float r = 2.5 + amount * 7.5;
  vec2 s = u_texelSize * r;
  vec3 blurred = sharpCol * 0.16;
  blurred += texture2D(u_texture, clamp(uv + vec2( s.x,  0.0), 0.0, 1.0)).rgb * 0.105;
  blurred += texture2D(u_texture, clamp(uv + vec2(-s.x,  0.0), 0.0, 1.0)).rgb * 0.105;
  blurred += texture2D(u_texture, clamp(uv + vec2( 0.0,  s.y), 0.0, 1.0)).rgb * 0.105;
  blurred += texture2D(u_texture, clamp(uv + vec2( 0.0, -s.y), 0.0, 1.0)).rgb * 0.105;
  blurred += texture2D(u_texture, clamp(uv + vec2( s.x,  s.y) * 0.8, 0.0, 1.0)).rgb * 0.105;
  blurred += texture2D(u_texture, clamp(uv + vec2(-s.x,  s.y) * 0.8, 0.0, 1.0)).rgb * 0.105;
  blurred += texture2D(u_texture, clamp(uv + vec2( s.x, -s.y) * 0.8, 0.0, 1.0)).rgb * 0.105;
  blurred += texture2D(u_texture, clamp(uv + vec2(-s.x, -s.y) * 0.8, 0.0, 1.0)).rgb * 0.105;
  return mix(sharpCol, blurred, mask);
}

vec3 applyHueRotate(vec3 color, float cosA, float sinA) {
  vec3 k = vec3(0.57735);
  return color * cosA + cross(k, color) * sinA + k * dot(k, color) * (1.0 - cosA);
}

float rand(vec2 co) {
  return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec3 col = texture2D(u_texture, v_texCoord).rgb;

  // 1. Beauty skin smoothing
  if (u_beauty > 0.01) {
    col = applyBeautySmooth(v_texCoord, col, u_beauty);
  }

  // 2. Portrait background blur
  if (u_bgBlur > 0.01) {
    col = applyPortraitBgBlur(v_texCoord, col, u_bgBlur);
  }

  // 3. Face enhancement (gentle midtone lift + crisp local micro-contrast)
  if (u_faceEnhance > 0.01) {
    vec3 blurRef = (
      texture2D(u_texture, clamp(v_texCoord + vec2(u_texelSize.x, 0.0), 0.0, 1.0)).rgb +
      texture2D(u_texture, clamp(v_texCoord - vec2(u_texelSize.x, 0.0), 0.0, 1.0)).rgb +
      texture2D(u_texture, clamp(v_texCoord + vec2(0.0, u_texelSize.y), 0.0, 1.0)).rgb +
      texture2D(u_texture, clamp(v_texCoord - vec2(0.0, u_texelSize.y), 0.0, 1.0)).rgb
    ) * 0.25;
    vec3 detail = col - blurRef;
    col += detail * (u_faceEnhance * 0.75);
    float y = luma(col);
    float midBoost = (1.0 - abs(y - 0.5) * 2.0) * u_faceEnhance * 0.09;
    col += vec3(midBoost);
  }

  // 4. Brightness & Contrast
  col *= u_brightness;
  col = (col - 0.5) * u_contrast + 0.5;

  // 5. Color Temperature (-1 cool cyan/blue to +1 warm amber)
  if (abs(u_temperature) > 0.01) {
    col.r += u_temperature * 0.11;
    col.g += u_temperature * 0.02;
    col.b -= u_temperature * 0.11;
  }

  // 6. Hue Rotate
  if (abs(u_hueSin) > 0.002) {
    col = applyHueRotate(col, u_hueCos, u_hueSin);
  }

  // 7. Saturation
  float g = luma(col);
  col = mix(vec3(g), col, u_saturation);

  // 8. Sepia & Grayscale
  if (u_sepia > 0.005) {
    vec3 sep = vec3(
      dot(col, vec3(0.393, 0.769, 0.189)),
      dot(col, vec3(0.349, 0.686, 0.168)),
      dot(col, vec3(0.272, 0.534, 0.131))
    );
    col = mix(col, sep, u_sepia);
  }
  if (u_grayscale > 0.005) {
    float lum = luma(col);
    col = mix(col, vec3(lum), u_grayscale);
  }

  // 9. Vignette
  if (u_vignette > 0.01) {
    float d = length(v_texCoord - 0.5) * 1.414;
    float vig = smoothstep(0.5, 1.15, d);
    col *= 1.0 - vig * u_vignette * 0.55;
  }

  // 10. Subtle Film Grain
  if (u_grain > 0.01) {
    float n = (rand(v_texCoord + vec2(u_time * 0.013, u_time * 0.019)) - 0.5) * 0.075 * u_grain;
    col += vec3(n);
  }

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export type FilterBackendKind = 'webgl' | 'canvas2d' | 'css';

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * Shared GPU/WebGL video filter renderer with automatic Canvas2D fallback for older Android WebViews.
 * Completely on-device — never uploads camera frames anywhere.
 */
export class VioVideoFilterRenderer {
  public readonly canvas: HTMLCanvasElement;
  public readonly backend: 'webgl' | 'canvas2d';
  private gl: WebGLRenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private startTime = performance.now();
  private disposed = false;

  constructor(existingCanvas?: HTMLCanvasElement) {
    this.canvas = existingCanvas || document.createElement('canvas');
    if (this.initWebGl()) {
      this.backend = 'webgl';
    } else {
      this.backend = 'canvas2d';
      this.ctx2d = this.canvas.getContext('2d');
    }
  }

  private initWebGl(): boolean {
    try {
      const attrs: WebGLContextAttributes = {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
        powerPreference: 'low-power',
      };
      const gl = (this.canvas.getContext('webgl', attrs) ||
        this.canvas.getContext('experimental-webgl', attrs)) as WebGLRenderingContext | null;
      if (!gl) return false;

      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
      if (!vs || !fs) return false;

      const prog = gl.createProgram();
      if (!prog) return false;
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return false;
      }

      gl.useProgram(prog);

      const posBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const posLoc = gl.getAttribLocation(prog, 'a_position');
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      const texBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, texBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      const texLoc = gl.getAttribLocation(prog, 'a_texCoord');
      gl.enableVertexAttribArray(texLoc);
      gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0);

      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      this.gl = gl;
      this.program = prog;
      this.texture = tex;

      const names = [
        'u_texture',
        'u_texelSize',
        'u_mirror',
        'u_brightness',
        'u_contrast',
        'u_saturation',
        'u_temperature',
        'u_sepia',
        'u_grayscale',
        'u_hueCos',
        'u_hueSin',
        'u_beauty',
        'u_faceEnhance',
        'u_bgBlur',
        'u_vignette',
        'u_grain',
        'u_time',
      ];
      for (const n of names) {
        this.uniforms[n] = gl.getUniformLocation(prog, n);
      }

      this.canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
      });

      return true;
    } catch {
      return false;
    }
  }

  public getMaxTextureSize(): number {
    if (!this.gl) return 2048;
    try {
      return Number(this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE)) || 2048;
    } catch {
      return 2048;
    }
  }

  public renderFrame(
    source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap,
    config: VideoFilterAdjustments,
    options?: {
      width?: number;
      height?: number;
      mirror?: boolean;
      lowPower?: boolean;
    }
  ): boolean {
    if (this.disposed) return false;
    const isVideo = typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement;
    if (isVideo && source.readyState < 2) return false;

    const srcW = isVideo ? source.videoWidth : source.width;
    const srcH = isVideo ? source.videoHeight : source.height;
    const targetW = Math.max(2, Math.round(options?.width || srcW || 640));
    const targetH = Math.max(2, Math.round(options?.height || srcH || 360));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const mirror = Boolean(options?.mirror);
    const lowPower = Boolean(options?.lowPower);
    const u: ResolvedFilterUniforms = resolveFilterUniforms(config);

    if (this.backend === 'webgl' && this.gl && this.program && this.texture && !this.gl.isContextLost()) {
      const gl = this.gl;
      gl.viewport(0, 0, targetW, targetH);
      gl.useProgram(this.program);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
      } catch {
        return false;
      }

      gl.uniform1i(this.uniforms.u_texture, 0);
      gl.uniform2f(this.uniforms.u_texelSize, 1 / targetW, 1 / targetH);
      gl.uniform1f(this.uniforms.u_mirror, mirror ? 1 : 0);
      gl.uniform1f(this.uniforms.u_brightness, u.brightness);
      gl.uniform1f(this.uniforms.u_contrast, u.contrast);
      gl.uniform1f(this.uniforms.u_saturation, u.saturation);
      gl.uniform1f(this.uniforms.u_temperature, u.temperature);
      gl.uniform1f(this.uniforms.u_sepia, u.sepia);
      gl.uniform1f(this.uniforms.u_grayscale, u.grayscale);
      gl.uniform1f(this.uniforms.u_hueCos, Math.cos(u.hueRotateRad));
      gl.uniform1f(this.uniforms.u_hueSin, Math.sin(u.hueRotateRad));
      gl.uniform1f(this.uniforms.u_beauty, lowPower ? u.beauty * 0.6 : u.beauty);
      gl.uniform1f(this.uniforms.u_faceEnhance, u.faceEnhance);
      gl.uniform1f(this.uniforms.u_bgBlur, lowPower ? Math.min(0.65, u.backgroundBlur) : u.backgroundBlur);
      gl.uniform1f(this.uniforms.u_vignette, u.vignette);
      gl.uniform1f(this.uniforms.u_grain, lowPower ? 0 : u.grain);
      gl.uniform1f(this.uniforms.u_time, ((performance.now() - this.startTime) / 1000) % 1000);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return true;
    }

    // Canvas2D fallback (works even if WebGL is unavailable/lost on older WebViews)
    if (!this.ctx2d) {
      this.ctx2d = this.canvas.getContext('2d');
    }
    const ctx = this.ctx2d;
    if (!ctx) return false;
    ctx.save();
    if ('filter' in ctx) {
      ctx.filter = buildCssFilterFromAdjustments(config, lowPower);
    }
    if (mirror) {
      ctx.translate(targetW, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(source as CanvasImageSource, 0, 0, targetW, targetH);
    ctx.restore();

    if (u.vignette > 0.02) {
      const grad = ctx.createRadialGradient(
        targetW / 2,
        targetH / 2,
        Math.min(targetW, targetH) * 0.28,
        targetW / 2,
        targetH / 2,
        Math.max(targetW, targetH) * 0.72
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${(u.vignette * 0.55).toFixed(2)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, targetW, targetH);
    }
    return true;
  }

  public dispose(): void {
    this.disposed = true;
    if (this.gl) {
      try {
        if (this.texture) this.gl.deleteTexture(this.texture);
        if (this.program) this.gl.deleteProgram(this.program);
        this.gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // ignore cleanup errors
      }
      this.gl = null;
    }
    this.ctx2d = null;
  }
}

export function scaleDimensionsKeepingAspect(
  srcW: number,
  srcH: number,
  maxLongEdge: number
): { width: number; height: number } {
  const safeW = Math.max(2, srcW || 640);
  const safeH = Math.max(2, srcH || 360);
  const longEdge = Math.max(safeW, safeH);
  if (longEdge <= maxLongEdge) {
    return {
      width: Math.max(2, Math.floor(safeW / 2) * 2),
      height: Math.max(2, Math.floor(safeH / 2) * 2),
    };
  }
  const scale = maxLongEdge / longEdge;
  return {
    width: Math.max(2, Math.floor((safeW * scale) / 2) * 2),
    height: Math.max(2, Math.floor((safeH * scale) / 2) * 2),
  };
}

/**
 * Real-time MediaStream video filter processor shared by Video Calls & Reel Camera Recording.
 * Dynamically updates shader uniforms without interrupting active WebRTC peer connections or MediaRecorder!
 */
export class LiveStreamFilterProcessor {
  private renderer: VioVideoFilterRenderer | null = null;
  private sourceVideo: HTMLVideoElement | null = null;
  private rafId: number | null = null;
  private outStream: MediaStream | null = null;
  private config: VideoFilterAdjustments;
  private mirror = false;
  private lowPower = false;
  private maxEdge = 960;
  private targetFps = 24;
  private lastDrawMs = 0;

  constructor(initialConfig: VideoFilterAdjustments) {
    this.config = initialConfig;
  }

  public get backend(): FilterBackendKind {
    return this.renderer?.backend || 'css';
  }

  public setConfig(next: VideoFilterAdjustments): void {
    this.config = next;
  }

  public setOptions(opts: { mirror?: boolean; lowPower?: boolean; maxEdge?: number; targetFps?: number }): void {
    if (opts.mirror !== undefined) this.mirror = opts.mirror;
    if (opts.lowPower !== undefined) this.lowPower = opts.lowPower;
    if (opts.maxEdge !== undefined) this.maxEdge = Math.max(320, Math.min(1920, opts.maxEdge));
    if (opts.targetFps !== undefined) this.targetFps = Math.max(12, Math.min(30, opts.targetFps));
  }

  public attach(
    rawStream: MediaStream,
    opts?: { mirror?: boolean; lowPower?: boolean; maxEdge?: number; targetFps?: number; canvas?: HTMLCanvasElement }
  ): MediaStream | null {
    this.dispose();
    if (!rawStream.getVideoTracks().length) return null;
    if (opts) this.setOptions(opts);

    try {
      const renderer = new VioVideoFilterRenderer(opts?.canvas);
      if (typeof renderer.canvas.captureStream !== 'function') {
        renderer.dispose();
        return null;
      }
      this.renderer = renderer;

      const video = document.createElement('video');
      video.srcObject = rawStream;
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      this.sourceVideo = video;
      void video.play().catch(() => {});

      const loop = (now: number) => {
        if (!this.renderer || !this.sourceVideo) return;
        const minInterval = 1000 / this.targetFps;
        if (now - this.lastDrawMs >= minInterval) {
          if (this.sourceVideo.readyState >= 2) {
            const dims = scaleDimensionsKeepingAspect(
              this.sourceVideo.videoWidth,
              this.sourceVideo.videoHeight,
              Math.min(this.maxEdge, this.renderer.getMaxTextureSize())
            );
            this.renderer.renderFrame(this.sourceVideo, this.config, {
              width: dims.width,
              height: dims.height,
              mirror: this.mirror,
              lowPower: this.lowPower,
            });
            this.lastDrawMs = now;
          }
        }
        this.rafId = window.requestAnimationFrame(loop);
      };
      this.rafId = window.requestAnimationFrame(loop);

      const canvasStream = renderer.canvas.captureStream(this.targetFps);
      rawStream.getAudioTracks().forEach((t) => canvasStream.addTrack(t));
      this.outStream = canvasStream;
      return canvasStream;
    } catch {
      this.dispose();
      return null;
    }
  }

  public getVideoTrack(): MediaStreamTrack | null {
    return this.outStream?.getVideoTracks()[0] || null;
  }

  public dispose(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.outStream) {
      this.outStream.getVideoTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      this.outStream = null;
    }
    if (this.sourceVideo) {
      try {
        this.sourceVideo.pause();
        this.sourceVideo.srcObject = null;
      } catch {
        // ignore
      }
      this.sourceVideo = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}

export function isVideoFilterExportSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const temp = document.createElement('canvas');
  return typeof temp.captureStream === 'function' && typeof MediaRecorder !== 'undefined';
}

/**
 * Renders a filtered JPEG thumbnail data URL from a video element using the shared filter engine.
 */
export function renderFilteredThumbnailDataUrl(
  videoEl: HTMLVideoElement,
  config: VideoFilterAdjustments,
  width = 640,
  height = 360
): string | null {
  try {
    const renderer = new VioVideoFilterRenderer();
    const ok = renderer.renderFrame(videoEl, config, { width, height });
    const dataUrl = ok ? renderer.canvas.toDataURL('image/jpeg', 0.86) : null;
    renderer.dispose();
    return dataUrl;
  } catch {
    return null;
  }
}

/**
 * Exports an uploaded Reel or Long Video File with all active GPU filters & adjustments permanently baked in.
 * Preserves native aspect ratio and high bitrate (up to 6 Mbps for Long Videos) + synchronized audio track.
 */
export async function exportFilteredVideoToFile(params: {
  sourceFile: File;
  config: VideoFilterAdjustments;
  trimStartSec?: number;
  trimEndSec?: number;
  isMutedAudio?: boolean;
  maxLongEdge?: number; // e.g., 1080 for Reels, 1920 for Long Videos
  videoBitsPerSecond?: number;
  onProgress?: (pct: number) => void;
}): Promise<File> {
  if (!isVideoFilterExportSupported()) {
    throw new Error('This browser/WebView does not support client-side video export. Filters remain saved as playback metadata.');
  }
  if (isFilterConfigNeutral(params.config)) {
    return params.sourceFile;
  }

  const objUrl = URL.createObjectURL(params.sourceFile);
  const videoEl = document.createElement('video');
  videoEl.src = objUrl;
  videoEl.playsInline = true;
  videoEl.preload = 'auto';
  videoEl.muted = Boolean(params.isMutedAudio);
  videoEl.crossOrigin = 'anonymous';

  let renderer: VioVideoFilterRenderer | null = null;
  let audioCtx: AudioContext | null = null;
  let rafId: number | null = null;

  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        videoEl.removeEventListener('loadedmetadata', onReady);
        videoEl.removeEventListener('error', onErr);
      };
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error('Could not decode the selected video file for filter export.'));
      };
      videoEl.addEventListener('loadedmetadata', onReady);
      videoEl.addEventListener('error', onErr);
      videoEl.load();
    });

    const rawDuration = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 1;
    const startSec = Math.max(0, Math.min(rawDuration - 0.1, params.trimStartSec ?? 0));
    const endSec = Math.max(startSec + 0.1, Math.min(rawDuration, params.trimEndSec ?? rawDuration));
    const clipDuration = Math.max(0.2, endSec - startSec);

    renderer = new VioVideoFilterRenderer();
    const maxEdge = Math.min(params.maxLongEdge ?? 1920, renderer.getMaxTextureSize());
    const dims = scaleDimensionsKeepingAspect(videoEl.videoWidth, videoEl.videoHeight, maxEdge);

    // Seek to clip start before starting capture
    if (startSec > 0.05) {
      await new Promise<void>((resolve) => {
        const done = () => {
          videoEl.removeEventListener('seeked', done);
          resolve();
        };
        videoEl.addEventListener('seeked', done);
        videoEl.currentTime = startSec;
      });
    }

    // Draw initial frame so canvas dimensions and WebGL texture are warmed up
    renderer.renderFrame(videoEl, params.config, { width: dims.width, height: dims.height });

    const canvasStream = renderer.canvas.captureStream(30);
    const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    // Preserve original audio cleanly via Web Audio API destination unless muted
    if (!params.isMutedAudio) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtor) {
        try {
          audioCtx = new AudioCtor();
          if (audioCtx.state === 'suspended') {
            await audioCtx.resume();
          }
          const srcNode = audioCtx.createMediaElementSource(videoEl);
          const destNode = audioCtx.createMediaStreamDestination();
          srcNode.connect(destNode);
          destNode.stream.getAudioTracks().forEach((t) => combinedTracks.push(t));
        } catch {
          // Proceed video-only if AudioContext routing fails on restricted WebView
        }
      }
    }

    const mimeCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4',
    ];
    const preferredMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
    const bps = params.videoBitsPerSecond ?? (Math.max(dims.width, dims.height) >= 1280 ? 5_500_000 : 3_200_000);
    const combinedStream = new MediaStream(combinedTracks);
    const recorder = preferredMime
      ? new MediaRecorder(combinedStream, { mimeType: preferredMime, videoBitsPerSecond: bps })
      : new MediaRecorder(combinedStream, { videoBitsPerSecond: bps });

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const doneBlob = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || preferredMime || 'video/webm' }));
      recorder.onerror = () => reject(new Error('MediaRecorder failed while exporting filtered video.'));
    });

    let stopped = false;
    const drawLoop = () => {
      if (stopped || !renderer) return;
      renderer.renderFrame(videoEl, params.config, { width: dims.width, height: dims.height });
      const elapsed = Math.max(0, videoEl.currentTime - startSec);
      params.onProgress?.(Math.min(99, Math.round((elapsed / clipDuration) * 100)));
      if (videoEl.currentTime >= endSec - 0.03 || videoEl.ended) {
        return;
      }
      rafId = window.requestAnimationFrame(drawLoop);
    };

    recorder.start(250);
    await videoEl.play();
    rafId = window.requestAnimationFrame(drawLoop);

    await new Promise<void>((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(safetyTimer);
        videoEl.removeEventListener('ended', finish);
        videoEl.removeEventListener('timeupdate', checkEnd);
        resolve();
      };
      const checkEnd = () => {
        if (videoEl.currentTime >= endSec - 0.03) finish();
      };
      const safetyTimer = window.setTimeout(finish, Math.ceil((clipDuration + 1.5) * 1000));
      videoEl.addEventListener('ended', finish);
      videoEl.addEventListener('timeupdate', checkEnd);
    });

    stopped = true;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    videoEl.pause();
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }

    const blob = await doneBlob;
    params.onProgress?.(100);
    const ext = (preferredMime || 'video/webm').includes('mp4') ? 'mp4' : 'webm';
    const baseName = params.sourceFile.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'vio_video';
    return new File([blob], `${baseName}_filtered.${ext}`, { type: blob.type || 'video/webm' });
  } finally {
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    videoEl.pause();
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    renderer?.dispose();
    URL.revokeObjectURL(objUrl);
  }
}
