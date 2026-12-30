/**
 * WebGL2 rotational homography latency mask (H = K R_delta K^-1),
 * dual-texture inter-frame temporal cross-fade, and per-spell post-processing FX.
 */

const VERTEX_SHADER = `#version 300 es
in vec2 position;
out vec2 uv;
void main() {
  uv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D prevFrame;
uniform sampler2D currFrame;
uniform float blendAlpha;
uniform mat3 K;
uniform mat3 Ki;
uniform mat3 Rdelta;
uniform float chroma;
uniform float vignette;
uniform float spellIntensity;
uniform int spellType; // 0=none, 1=frost, 2=storm, 3=solar
uniform float timeSec;
uniform float lowHealth;
uniform bool debugWarp;
in vec2 uv;
out vec4 outColor;

vec2 warpUv(vec2 sourceUv) {
  vec3 cameraRay = Ki * vec3(sourceUv, 1.0);
  vec3 warped = K * Rdelta * cameraRay;
  return warped.xy / max(abs(warped.z), 0.00001);
}

vec3 sampleBlended(vec2 coord) {
  // ImageBitmap uploads top-to-bottom (row 0 = top of image) because WebGL2 ignores
  // UNPACK_FLIP_Y_WEBGL for ImageBitmap in Chromium/Edge; map WebGL bottom-up UV to top-down texture V.
  vec2 c = clamp(coord, 0.0, 1.0);
  vec2 texUv = vec2(c.x, 1.0 - c.y);
  vec3 prevCol = texture(prevFrame, texUv).rgb;
  vec3 currCol = texture(currFrame, texUv).rgb;
  return mix(prevCol, currCol, blendAlpha);
}

void main() {
  vec2 warpedUv = warpUv(uv);
  float fx = clamp(spellIntensity, 0.0, 1.0);
  float distFromCenter = distance(uv, vec2(0.5)) * 1.4142;

  vec2 distortion = vec2(0.0);
  if (fx > 0.001) {
    if (spellType == 1) {
      float wave = sin(distFromCenter * 28.0 - timeSec * 14.0);
      distortion = normalize(uv - vec2(0.5) + vec2(1e-4)) * wave * fx * 0.0065;
    } else if (spellType == 2) {
      float boltJitter = sin(uv.y * 95.0 + timeSec * 42.0) * cos(uv.y * 31.0 - timeSec * 25.0);
      distortion = vec2(boltJitter * fx * 0.011, 0.0);
    } else if (spellType == 3) {
      distortion = vec2(sin(uv.y * 36.0 - timeSec * 16.0), cos(uv.x * 28.0 - timeSec * 12.0)) * fx * 0.0085;
    }
  }

  // Gentle 4% zoom-in overscan keeps homography rotation warps edge-free without black wedges
  vec2 overscanUv = (warpedUv - 0.5) * 0.94 + 0.5;
  vec2 sampleUv = overscanUv + distortion;
  float inside = 1.0;
  vec2 clampedUv = clamp(sampleUv, 0.002, 0.998);

  float spellChroma = (spellType == 2 ? 0.022 : (spellType == 3 ? 0.012 : 0.006)) * fx;
  float totalChroma = chroma * lowHealth + spellChroma;
  vec2 aberration = (clampedUv - vec2(0.5)) * totalChroma;

  vec3 color = vec3(
      sampleBlended(clampedUv + aberration).r,
      sampleBlended(clampedUv).g,
      sampleBlended(clampedUv - aberration).b);

  if (fx > 0.001) {
    float rim = smoothstep(0.28, 1.05, distFromCenter);
    if (spellType == 1) {
      float icePattern = 0.65 + 0.35 * sin(uv.x * 48.0) * cos(uv.y * 48.0);
      vec3 frostColor = vec3(0.42, 0.90, 1.0);
      color = mix(color, color * vec3(0.75, 0.96, 1.18) + frostColor * 0.35, fx * (0.28 + 0.65 * rim * icePattern));
    } else if (spellType == 2) {
      float arcPulse = 0.6 + 0.4 * abs(sin(timeSec * 36.0));
      vec3 stormColor = mix(vec3(0.58, 0.32, 1.0), vec3(0.35, 0.95, 1.0), rim);
      color = mix(color, color * vec3(0.95, 0.85, 1.25) + stormColor * 0.45 * arcPulse, fx * (0.30 + 0.60 * rim));
    } else if (spellType == 3) {
      float flareGlow = exp(-distFromCenter * 2.2) * 0.55 + rim * 0.45;
      vec3 solarColor = vec3(1.0, 0.68, 0.20);
      color = mix(color, color * vec3(1.22, 0.98, 0.72) + solarColor * 0.48, fx * flareGlow);
    }
  }

  float edgeFade = 1.0 - vignette * smoothstep(0.42, 1.05, distFromCenter);
  color *= edgeFade * inside;

  if (debugWarp) {
    color = mix(color, vec3(fract(warpedUv), abs(warpedUv.x - uv.x) * 6.0), 0.55);
  }
  outColor = vec4(color, 1.0);
}`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || 'Shader compilation failed');
  }
  return shader;
}

/** Invert a 3x3 matrix represented in WebGL column-major order. */
export function invertMat3(matrix) {
  const a00 = matrix[0]; const a01 = matrix[3]; const a02 = matrix[6];
  const a10 = matrix[1]; const a11 = matrix[4]; const a12 = matrix[7];
  const a20 = matrix[2]; const a21 = matrix[5]; const a22 = matrix[8];
  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;
  const determinant = a00 * b01 + a01 * b11 + a02 * b21;
  if (Math.abs(determinant) < 1e-10) {
    throw new Error('Camera intrinsics matrix is singular');
  }
  const inverse = 1 / determinant;
  const r00 = b01;
  const r01 = a02 * a21 - a01 * a22;
  const r02 = a01 * a12 - a02 * a11;
  const r10 = b11;
  const r11 = a00 * a22 - a02 * a20;
  const r12 = a02 * a10 - a00 * a12;
  const r20 = b21;
  const r21 = a01 * a20 - a00 * a21;
  const r22 = a00 * a11 - a01 * a10;
  return new Float32Array([
    r00 * inverse, r10 * inverse, r20 * inverse,
    r01 * inverse, r11 * inverse, r21 * inverse,
    r02 * inverse, r12 * inverse, r22 * inverse,
  ]);
}

function lookRotation(yaw, pitch) {
  const cy = Math.cos(yaw); const sy = Math.sin(yaw);
  const cx = Math.cos(pitch); const sx = Math.sin(pitch);
  return new Float32Array([
    cy, sy * sx, -sy * cx,
    0, cx, sx,
    sy, -cy * sx, cy * cx,
  ]);
}

function createFrameTexture(gl) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

export class HomographyRenderer {
  constructor(canvas) {
    this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
    if (!this.gl) throw new Error('WebGL2 unavailable');
    const gl = this.gl;
    this.program = gl.createProgram();
    gl.attachShader(this.program, compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(this.program, compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(this.program) || 'Shader link failed');
    }
    this.locations = Object.fromEntries(
      [
        'prevFrame', 'currFrame', 'blendAlpha',
        'K', 'Ki', 'Rdelta', 'chroma', 'vignette',
        'spellIntensity', 'spellType', 'timeSec', 'lowHealth', 'debugWarp',
      ].map((name) => [name, gl.getUniformLocation(this.program, name)]),
    );
    this.prevTexture = createFrameTexture(gl);
    this.currTexture = createFrameTexture(gl);
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(this.program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    this.K = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    this.Ki = invertMat3(this.K);
    this.Rdelta = this.Ki.slice();
    this.pendingYaw = 0;
    this.pendingPitch = 0;
    this.sourceWidth = 832;
    this.sourceHeight = 480;
    this.hasFrame = false;
    this.hasPrevFrame = false;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  setCameraIntrinsics(fx, fy, cx, cy, width = this.sourceWidth, height = this.sourceHeight) {
    this.pixelIntrinsics = [Number(fx), Number(fy), Number(cx), Number(cy)];
    this.sourceWidth = Math.max(1, Number(width));
    this.sourceHeight = Math.max(1, Number(height));
    const normalizedFx = Number(fx) / this.sourceWidth;
    const normalizedFy = Number(fy) / this.sourceHeight;
    const normalizedCx = Number(cx) / this.sourceWidth;
    const normalizedCy = Number(cy) / this.sourceHeight;
    this.K = new Float32Array([
      normalizedFx, 0, 0,
      0, normalizedFy, 0,
      normalizedCx, normalizedCy, 1,
    ]);
    this.Ki = invertMat3(this.K);
  }

  resetDelta() {
    this.pendingYaw = 0;
    this.pendingPitch = 0;
    this.Rdelta = lookRotation(0, 0);
  }

  /** Smoothly relax client-side rotational warp as the neural world model catches up. */
  decayDelta(dt, halfLifeSec = 0.35) {
    const k = Math.exp(-Math.LN2 * Math.max(0, dt) / Math.max(0.05, halfLifeSec));
    this.pendingYaw *= k;
    this.pendingPitch *= k;
    if (Math.abs(this.pendingYaw) < 1e-4) this.pendingYaw = 0;
    if (Math.abs(this.pendingPitch) < 1e-4) this.pendingPitch = 0;
  }

  clampDelta(value) {
    return Math.max(-0.10, Math.min(0.10, Number(value) || 0));
  }

  setMouseDelta(dx, dy) {
    this.pendingYaw = this.clampDelta(this.pendingYaw + Number(dx) * 0.0014);
    this.pendingPitch = this.clampDelta(this.pendingPitch + Number(dy) * 0.0012);
  }

  setRotationDelta(yaw, pitch) {
    this.pendingYaw = this.clampDelta(yaw);
    this.pendingPitch = this.clampDelta(pitch);
  }

  render(source = null, options = {}) {
    const gl = this.gl;
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    if (source) {
      const sourceWidth = Number(source.width) || this.sourceWidth;
      const sourceHeight = Number(source.height) || this.sourceHeight;
      if (sourceWidth !== this.sourceWidth || sourceHeight !== this.sourceHeight) {
        const [fx, fy, cx, cy] = this.pixelIntrinsics ?? [832, 832, 416, 240];
        this.setCameraIntrinsics(fx, fy, cx, cy, sourceWidth, sourceHeight);
      }
      if (!this.hasFrame) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.prevTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.currTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        this.hasFrame = true;
        this.hasPrevFrame = true;
      } else {
        const oldPrev = this.prevTexture;
        this.prevTexture = this.currTexture;
        this.currTexture = oldPrev;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.currTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      }
    }

    if (!this.hasFrame) return false;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.prevTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.currTexture);

    this.Rdelta = lookRotation(this.pendingYaw, this.pendingPitch);
    gl.uniform1i(this.locations.prevFrame, 0);
    gl.uniform1i(this.locations.currFrame, 1);
    gl.uniform1f(this.locations.blendAlpha, this.hasPrevFrame ? (options.blendAlpha ?? 1.0) : 1.0);
    gl.uniformMatrix3fv(this.locations.K, false, this.K);
    gl.uniformMatrix3fv(this.locations.Ki, false, this.Ki);
    gl.uniformMatrix3fv(this.locations.Rdelta, false, this.Rdelta);
    gl.uniform1f(this.locations.chroma, options.chroma ?? 0.015);
    gl.uniform1f(this.locations.vignette, options.vignette ?? 0.14);
    gl.uniform1f(this.locations.spellIntensity, options.spellIntensity ?? 0.0);
    gl.uniform1i(this.locations.spellType, options.spellType ?? 0);
    gl.uniform1f(this.locations.timeSec, options.timeSec ?? 0.0);
    gl.uniform1f(this.locations.lowHealth, options.lowHealth ?? 0.0);
    gl.uniform1i(this.locations.debugWarp, options.debug ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }
}
