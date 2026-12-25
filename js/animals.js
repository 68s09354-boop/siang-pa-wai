/* ปั้นสัตว์ทะเล 3 มิติจากรูปทรงนุ่ม ๆ (signed distance field) ลงลายผิวทีละพิกเซล และปลูกขนให้แมวน้ำ */
THREE.ColorManagement.legacyMode = false;

const Animals = (() => {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  /* ---------- เนื้อขน: noise 3 มิติ ---------- */
  const N = 32, nd = new Uint8Array(N * N * N);
  for (let i = 0; i < nd.length; i++) nd[i] = rnd() * 255;
  const noise3 = new THREE.Data3DTexture(nd, N, N, N);
  noise3.format = THREE.RedFormat;
  noise3.wrapS = noise3.wrapT = noise3.wrapR = THREE.RepeatWrapping;
  noise3.minFilter = THREE.LinearMipmapLinearFilter;
  noise3.magFilter = THREE.LinearFilter;
  noise3.generateMipmaps = true;
  noise3.unpackAlignment = 1;
  noise3.needsUpdate = true;
  const cpuNoise = (x, y, z) => {
    const f = Math.floor, X = f(x), Y = f(y), Z = f(z);
    const s = t => t * t * (3 - 2 * t), u = s(x - X), v = s(y - Y), w = s(z - Z);
    const g = (a, b, c) => nd[((a & 31) * 32 + (b & 31)) * 32 + (c & 31)] / 255;
    return lerp(lerp(lerp(g(X, Y, Z), g(X + 1, Y, Z), u), lerp(g(X, Y + 1, Z), g(X + 1, Y + 1, Z), u), v),
      lerp(lerp(g(X, Y, Z + 1), g(X + 1, Y, Z + 1), u), lerp(g(X, Y + 1, Z + 1), g(X + 1, Y + 1, Z + 1), u), v), w);
  };

  /* ---------- SDF ---------- */
  function primDist(p, x, y, z) {
    if (p.t === 0) {
      let a = x - p.c[0], b = y - p.c[1], c = z - p.c[2];
      if (p.m) {
        const m = p.m, A = m[0] * a + m[1] * b + m[2] * c, B = m[4] * a + m[5] * b + m[6] * c, C = m[8] * a + m[9] * b + m[10] * c;
        a = A; b = B; c = C;
      }
      const r = p.r, k0 = Math.hypot(a / r[0], b / r[1], c / r[2]);
      const k1 = Math.hypot(a / (r[0] * r[0]), b / (r[1] * r[1]), c / (r[2] * r[2]));
      return k1 < 1e-6 ? -Math.min(r[0], r[1], r[2]) : k0 * (k0 - 1) / k1;
    }
    const a = p.a, b = p.b, bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
    return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - lerp(p.ra, p.rb, h);
  }
  function field(ps, x, y, z) {
    let d = 9;
    for (let i = 0; i < ps.length; i++) {
      const q = primDist(ps[i], x, y, z), k = ps[i].k;
      if (ps[i].cut) { const h = Math.max(k - Math.abs(d + q), 0) / k; d = Math.max(d, -q) + h * h * k * .25; }
      else { const h = Math.max(k - Math.abs(d - q), 0) / k; d = Math.min(d, q) - h * h * k * .25; }
    }
    return d;
  }
  function grad(ps, x, y, z, e = .008) {
    const g = V(field(ps, x + e, y, z) - field(ps, x - e, y, z), field(ps, x, y + e, z) - field(ps, x, y - e, z), field(ps, x, y, z + e) - field(ps, x, y, z - e));
    return g.multiplyScalar(1 / (2 * e));
  }

  /* ---------- สร้างผิว (surface nets) ---------- */
  function mesh(ps, lo, hi, s) {
    const n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / s) + 1), [nx, ny, nz] = n;
    const F = new Float32Array(nx * ny * nz).fill(1), id = (i, j, k) => (k * ny + j) * nx + i;
    const B = 5;
    for (let K = 0; K < nz; K += B) for (let J = 0; J < ny; J += B) for (let I = 0; I < nx; I += B) {
      const c = field(ps, lo[0] + (I + B / 2) * s, lo[1] + (J + B / 2) * s, lo[2] + (K + B / 2) * s);
      const far = Math.abs(c) > B * s * 1.7;
      for (let k = K; k < Math.min(nz, K + B); k++) for (let j = J; j < Math.min(ny, J + B); j++) for (let i = I; i < Math.min(nx, I + B); i++)
        F[id(i, j, k)] = far ? c : field(ps, lo[0] + i * s, lo[1] + j * s, lo[2] + k * s);
    }
    const vi = new Int32Array(F.length).fill(-1), P = [], T = [];
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let m = 0, x = 0, y = 0, z = 0, c = 0; const f = [];
      for (let q = 0; q < 8; q++) { const v = F[id(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]; f.push(v); if (v < 0) m |= 1 << q; }
      if (m === 0 || m === 255) continue;
      for (let a = 0; a < 8; a++) for (let ax = 0; ax < 3; ax++) {
        const b = a | 1 << ax; if (b === a || (f[a] < 0) === (f[b] < 0)) continue;
        const t = f[a] / (f[a] - f[b]);
        x += (a & 1) + (ax === 0 ? t : 0); y += (a >> 1 & 1) + (ax === 1 ? t : 0); z += (a >> 2) + (ax === 2 ? t : 0); c++;
      }
      vi[id(i, j, k)] = P.length / 3;
      P.push(lo[0] + (i + x / c) * s, lo[1] + (j + y / c) * s, lo[2] + (k + z / c) * s);
    }
    const quad = (a, b, c, d, inside) => { if (Math.min(a, b, c, d) < 0) return; inside ? T.push(a, b, c, a, c, d) : T.push(a, c, b, a, d, c); };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const o = F[id(i, j, k)] < 0;
      if (o !== F[id(i + 1, j, k)] < 0) quad(vi[id(i, j, k)], vi[id(i, j - 1, k)], vi[id(i, j - 1, k - 1)], vi[id(i, j, k - 1)], o);
      if (o !== F[id(i, j + 1, k)] < 0) quad(vi[id(i, j, k)], vi[id(i, j, k - 1)], vi[id(i - 1, j, k - 1)], vi[id(i - 1, j, k)], o);
      if (o !== F[id(i, j, k + 1)] < 0) quad(vi[id(i, j, k)], vi[id(i - 1, j, k)], vi[id(i - 1, j - 1, k)], vi[id(i, j - 1, k)], o);
    }
    return { P, T };
  }

  /* ---------- วัสดุขน ---------- */
  const time = { value: 0 };
  function furMaterial(o, shells, eyeR = '.1') {
    const m = o.skin ? new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .5, clearcoat: .32, clearcoatRoughness: .28, envMapIntensity: .55 }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, metalness: 0, envMapIntensity: .42 });
    if (shells) m.alphaToCoverage = true;
    m.onBeforeCompile = s => {
      s.uniforms.uN = { value: noise3 }; s.uniforms.uT = time;
      s.uniforms.uD = { value: o.density || 4.2 };
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        ${shells ? 'attribute float aLayer;' : 'const float aLayer=0.;'} attribute vec4 aFur; uniform float uT; varying float vH; varying vec3 vP; varying float vL;`)
        .replace('#include <begin_vertex>', `vec3 transformed=position; vH=aLayer; vP=position; vL=aFur.w;
          transformed+=(normal*aLayer*.85+aFur.xyz*aLayer*aLayer*.95)*aFur.w;
          transformed.x+=sin(uT*1.7+position.z*3.+position.y*2.)*.07*aFur.w*aLayer*aLayer;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        uniform highp sampler3D uN; uniform float uD; varying float vH; varying vec3 vP; varying float vL; float hg=0.;
        float N(vec3 p){return texture(uN,p).r;}
        vec3 hs(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
        float vor(vec3 p){vec3 i=floor(p),f=p-i;float a=9.,b=9.;for(int x=-1;x<2;x++)for(int y=-1;y<2;y++)for(int z=-1;z<2;z++){vec3 o=vec3(x,y,z);vec3 q=o+hs(i+o)-f;float d=dot(q,q);if(d<a){b=a;a=d;}else b=min(b,d);}return sqrt(b)-sqrt(a);}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float n1=clamp((texture(uN,vP*uD).r-.16)/.68,0.,1.); float n2=texture(uN,vP*uD*.17+.3).r; float n3=texture(uN,vP*uD*.05).r;
          float hair=n1*.78+n2*.34; float cover=1.;
          ${shells ? `cover=clamp((hair-vH)/max(fwidth(hair)*1.1,.05)+.35,0.,1.); if(vL<.004||cover<.12) discard;` : ''}
          float depth=smoothstep(.0,.05,vL);
          ${o.frag ? `{vec3 p=vP;vec3 c=diffuseColor.rgb;float eyeD=step(.004,vL);${o.frag} diffuseColor.rgb=mix(c,diffuseColor.rgb,eyeD);}` : ''}
          ${o.cheekP ? `{float q=distance(vec3(abs(vP.x),vP.yz),vec3(${o.cheekP}))/${(o.cheekR * 1.25).toFixed(3)};diffuseColor.rgb=mix(diffuseColor.rgb,vec3(${o.cheekC || '.95,.22,.20'}),smoothstep(1.,.2,q)*.8);}` : ''}
          ${o.skin ? `{diffuseColor.rgb=max(mix(vec3(dot(diffuseColor.rgb,vec3(.3,.59,.11))),diffuseColor.rgb,1.3),vec3(.004))*.93;float q=distance(vec3(abs(vP.x),vP.yz),vec3(${o.eyeP}))/${eyeR};diffuseColor.rgb*=mix(1.,.22,smoothstep(.98,.72,q));}` : ''}
          ${o.skin ? 'depth=0.;n2=.5+(n2-.5)*.4;' : ''}
          diffuseColor.rgb*=mix(1.,mix(.5,1.13,smoothstep(0.,.85,vH)),depth)*(.8+.4*n2)*(.93+.14*n3);`)
        .replace('#include <normal_fragment_maps>', o.skin ? `
          vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition); vec3 r1=cross(sy,normal), r2=cross(normal,sx); float dt=dot(sx,r1);
          normal=normalize(abs(dt)*normal-sign(dt)*(dFdx(hg)*r1+dFdy(hg)*r2));` : '')
        .replace('#include <output_fragment>', `
          float rim=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),3.);
          outgoingLight+=diffuseColor.rgb*rim*${o.skin ? '.18' : '.3'};
          gl_FragColor=vec4(outgoingLight,${shells ? 'cover' : '1.'});`);
    };
    m.customProgramCacheKey = () => 'fur' + o.th + !!shells;
    return m;
  }

  function eyeTexture(iris, dark) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const g = c.getContext('2d'); g.fillStyle = '#17100c'; g.fillRect(0, 0, 512, 256);
    const X = 128, Y = 128, R = 88;
    const q = g.createRadialGradient(X, Y + 34, 4, X, Y, R);
    q.addColorStop(0, iris); q.addColorStop(.72, iris); q.addColorStop(1, dark);
    g.fillStyle = q; g.beginPath(); g.arc(X, Y, R, 0, 7); g.fill();
    g.globalAlpha = .35;
    for (let i = 0; i < 90; i++) { const a = i / 90 * 6.283; g.strokeStyle = i % 2 ? '#fff2c8' : dark; g.lineWidth = 1; g.beginPath(); g.moveTo(X + Math.cos(a) * 44, Y + Math.sin(a) * 44); g.lineTo(X + Math.cos(a) * (64 + rnd() * 18), Y + Math.sin(a) * (64 + rnd() * 18)); g.stroke(); }
    g.globalAlpha = 1; g.fillStyle = '#050303'; g.beginPath(); g.arc(X, Y, 56, 0, 7); g.fill();
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }

  /* ---------- แบบสัตว์ทะเลแต่ละตัว หันหน้าไปทาง +z ---------- */
  const DEF = {};
  DEF.clown = {
    th: 'ปลาการ์ตูน', food: 'กุ้งตัวจิ๋ว', foodKind: 'shrimp', foodH: .5, scale: 1.05, eat: .92, pic: [.82, 4.0], skin: true, swim: 'fish', home: .98, cheek: [.62, -.2, .78], cheekR: .085, cheekC: '1.,.20,.16', np: [.8, .1], hp: [.8, .2],
    make(d) {
      const o = '#f0700f';
      d.ell('body', [0, .8, -.02], [.31, .42, .48], o); d.ell('head', [0, .81, .28], [.35, .39, .37], o); d.ell('head', [0, .7, .6], [.12, .07, .07], '#f58a33', { k: .12 });
      d.bone('tail1', 'body', [0, .8, -.38]); d.bone('tail2', 'tail1', [0, .8, -.68]);
      d.cap('tail1', [0, .8, -.38], [0, .8, -.68], .25, .14, o, { k: .14 }); d.cap('tail2', [0, .8, -.68], [0, .8, -.84], .13, .11, o);
      const F = [o, '#17100c'];
      d.fan('tail2', [0, .9, -.84], [0, .7, -.84], [[0, 1.12, -1.12], [0, 1.02, -1.28], [0, .8, -1.33], [0, .58, -1.28], [0, .48, -1.12]], ...F);
      d.fan('body', [0, 1.12, .3], [0, .98, -.52], [[0, 1.33, .22], [0, 1.36, .0], [0, 1.24, -.16], [0, 1.34, -.36], [0, 1.12, -.68]], ...F);
      d.fan('body', [0, .44, -.12], [0, .62, -.52], [[0, .24, -.2], [0, .24, -.42], [0, .48, -.7]], ...F);
      d.sym(s => { const n = s > 0 ? 'L' : 'R'; d.bone('ear' + n, 'body', [.29 * s, .7, .06]); d.fan('ear' + n, [.28 * s, .78, .06], [.27 * s, .62, .05], [[.42 * s, .9, -.1], [.6 * s, .78, -.17], [.58 * s, .58, -.14], [.42 * s, .48, -.04]], ...F); d.fan('body', [.1 * s, .45, .24], [.08 * s, .42, .08], [[.17 * s, .24, .16], [.17 * s, .19, .02], [.12 * s, .27, -.08]], ...F); });
      d.eyes([.66, .16, .8], .128, '#7a4a2a', '#1c0d06'); d.smile([[.085, .72, .66], [.045, .692, .69], [0, .684, .7]]);
    },
    frag: `float w=(N(p*1.3)-.5)*.05; float zz=p.z+w; float cy=(p.y-.8);
      float a=abs(zz-(.14-cy*cy*.4))-.07-cy*cy*.12, b=abs(zz-(-.25+.07*exp(-cy*cy*28.)))-.06-.035*exp(-cy*cy*24.), e=abs(zz+.68)-.045; float d=min(a,min(b,e));
      c*=mix(.86,1.12,smoothstep(.5,1.1,p.y)); c=mix(c,vec3(.95,.44,.12),smoothstep(.72,.46,p.y)*.6);
      c=mix(c,vec3(.012,.010,.012),smoothstep(.034,.026,d)); c=mix(c,vec3(.93,.95,.94),smoothstep(.006,-.004,d));
      vec2 q=vec2(p.z*24.,p.y*24.); q.x+=step(1.,mod(q.y,2.))*.5; vec2 f=fract(q)-vec2(.5); hg=-smoothstep(.2,.7,length(f+vec2(.25,0.)))*.0035*smoothstep(.2,.0,p.z);`
  };
  DEF.turtle = {
    th: 'เต่าทะเล', food: 'หญ้าทะเล', foodKind: 'grass', foodH: .42, scale: 1.05, eat: 1.14, pic: [.8, 4.3], skin: true, swim: 'turtle', home: .7, np: [.68, .34], hp: [.78, .56], cheek: [.66, -.3, .7], cheekR: .085, cheekC: '1.,.30,.24',
    make(d) {
      const s0 = '#7d4a22', k = '#7f8f5a', y = '#ecd79a';
      d.ell('body', [0, .72, -.1], [.48, .37, .53], s0, { k: .05 }); d.ell('body', [0, .645, -.1], [.55, .09, .6], s0, { k: .07 }); d.ell('body', [0, .6, -.08], [.43, .18, .48], y, { k: .05 });
      d.cap('neck', [0, .66, .3], [0, .78, .6], .18, .18, k); d.ell('head', [0, .92, .72], [.345, .315, .325], k); d.ell('head', [0, .82, .95], [.17, .11, .1], '#a7ad72', { k: .14 });
      d.sym(s => {
        const n = s > 0 ? 'L' : 'R'; d.bone('ear' + n, 'body', [.38 * s, .63, .24]);
        d.cap('ear' + n, [.34 * s, .63, .24], [.52 * s, .61, .24], .115, .095, k, { k: .08 }); d.ell('ear' + n, [.68 * s, .6, .12], [.29, .055, .155], k, { k: .07, rot: [0, .62 * s, 0] });
        d.bone('H' + n, 'body', [.3 * s, .6, -.46]); d.ell('H' + n, [.4 * s, .59, -.6], [.2, .05, .125], k, { k: .06, rot: [0, .95 * s, 0] });
      });
      d.ell('body', [0, .6, -.7], [.05, .04, .09], k, { k: .05 });
      d.eyes([.6, .12, .8], .122, '#5b3a1c', '#150b05'); d.smile([[.11, .83, 1.0], [.06, .797, 1.04], [0, .787, 1.05]]);
    },
    frag: `vec2 q=(p.xz-vec2(0.,-.1))/vec2(.56,.61); vec2 sp=vec2(p.x*1.2,(p.z+.1)*1.28-.1); float rr=length(q); float sh=smoothstep(.62,.635,p.y)*smoothstep(1.03,1.0,rr);
      if(sh>.01){ float f1=9.,f2=9.; vec2 ce=vec2(0.); for(int i=0;i<13;i++){ vec2 o; if(i<5) o=vec2(0.,.44-.27*float(i)); else {float s=i<9?1.:-1.; float j=float(i<9?i-5:i-9); o=vec2(s*(.37-.045*abs(j-1.5)),.36-.29*j);} vec2 v=(sp-o)*(i<5?vec2(1.12,1.):vec2(1.)); float l=dot(v,v); if(l<f1){f2=f1;f1=l;ce=v;} else f2=min(f2,l);} float ed=sqrt(f2)-sqrt(f1); float ang=atan(ce.y,ce.x);
        float rim=smoothstep(.80,.82,rr); float mg=abs(fract(atan(q.y,q.x)*3.98)-.5)*2.; ed=mix(ed,min((1.-mg)*.14,(rr-.81)*.6),rim);
        float st=N(vec3(ang*1.1+p.x,sqrt(f1)*.35,ce.x*.2+3.)); float n=N(p*1.6);
        vec3 s=mix(vec3(.16,.062,.02),vec3(.56,.27,.075),smoothstep(.36,.66,st*.72+n*.28)); s=mix(s,vec3(.66,.38,.13),smoothstep(.1,.0,sqrt(f1))*.5); s=mix(vec3(.62,.46,.22),s,smoothstep(.004,.022,ed)); c=mix(c,s,sh); hg=(smoothstep(0.,.05,ed)*.014+st*.003)*sh; }
      else { float v=vor(p*vec3(7.5,8.,7.5)); float hd=smoothstep(.5,.62,p.z)*smoothstep(.97,.84,p.y+(p.z-.72)*.35); float top=smoothstep(.57,.63,p.y+step(.55,p.z)*.0); vec3 k=mix(vec3(.66,.60,.34),vec3(.13,.32,.07)*(.85+.4*N(p*2.)),smoothstep(.03,.12,v)*.9); k=mix(k,vec3(.50,.62,.24),hd*.85); c=mix(vec3(.80,.70,.42),k,top); hg=smoothstep(0.,.14,v)*.003*(1.-hd); }`
  };
  DEF.dolphin = {
    th: 'โลมา', food: 'ปลาทู', foodKind: 'fish', foodH: .5, scale: 1.08, eat: 1.0, pic: [.84, 4.6], skin: true, swim: 'dolphin', home: .62, cheek: [.74, -.24, .68], cheekR: .08, cheekC: '1.,.42,.46', np: [.82, .35], hp: [.82, .42],
    make(d) {
      const g = '#6d8fa8';
      d.ell('body', [0, .8, .02], [.335, .345, .52], g); d.ell('body', [0, .81, -.32], [.25, .26, .44], g, { k: .16 });
      d.ell('head', [0, .88, .42], [.355, .34, .36], g, { k: .14 }); d.cap('head', [0, .77, .68], [0, .765, .84], .135, .1, g, { k: .1 });
      d.bone('tail1', 'body', [0, .8, -.42]); d.bone('tail2', 'tail1', [0, .8, -.76]); d.bone('tail3', 'tail2', [0, .8, -1.04]);
      d.cap('tail1', [0, .8, -.42], [0, .8, -.76], .2, .12, g, { k: .16 }); d.cap('tail2', [0, .8, -.76], [0, .8, -1.06], .12, .058, g, { k: .1 });
      d.ell('body', [0, 1.13, -.14], [.042, .23, .13], g, { k: .1, rot: [.75, 0, 0] });
      d.sym(s => { const n = s > 0 ? 'L' : 'R'; d.ell('tail3', [.2 * s, .8, -1.13], [.25, .036, .095], g, { k: .06, rot: [0, .5 * s, 0] }); d.bone('ear' + n, 'body', [.22 * s, .62, .26]); d.ell('ear' + n, [.36 * s, .53, .14], [.23, .04, .095], g, { k: .07, rot: [0, .75 * s, -.42 * s] }); });
      d.eyes([.7, .02, .74], .108, '#33507a', '#070a12'); d.smile([[.125, .79, .76], [.075, .752, .88], [0, .742, .95]]);
    },
    frag: `float n=(N(p*vec3(.7,.7,.5))-.5)*.09; float y=p.y+n; vec3 t=vec3(.09,.25,.42),m=vec3(.22,.45,.62),b=vec3(.92,.93,.92);
      float fin=step(1.5,abs(p.x)*4.+max(0.,p.y-1.02)*6.+step(p.z,-.95)*2.); c=mix(b,m,smoothstep(.70,.79,y+.06*sin(p.z*3.+.6)-step(.72,p.z)*.0)); c=mix(c,t,smoothstep(.84,.98,y+.05*sin(p.z*3.4))); c=mix(c,t*1.25,fin*.85);
      float ey=smoothstep(.05,.0,abs(p.y-.83))*0.; hg=N(p*4.)*.0008;`
  };
  DEF.octo = {
    th: 'หมึกยักษ์', food: 'หอยเชลล์', foodKind: 'clam', foodH: .32, scale: 1.0, eat: 1.0, pic: [.86, 4.7], skin: true, swim: 'octo', np: [.7, 0], hp: [.75, 0], cheek: [.68, -.34, .72], cheekR: .1, cheekC: '1.,.13,.20',
    make(d) {
      const o = '#d9533f';
      d.ell('head', [0, 1.02, .02], [.45, .37, .41], o); d.ell('head', [0, 1.32, -.08], [.46, .44, .45], o, { k: .24 }); d.ell('body', [0, .74, .02], [.32, .18, .31], o, { k: .16 });
      for (let i = 0; i < 8; i++) {
        const a = (i + .5) / 8 * 6.2832, s = Math.sin(a), c = Math.cos(a), P = [[.2, .7], [.45, .46], [.65, .35], [.82, .42], [.8, .54]].map(([r, y]) => [s * r, y + (i % 2) * .03, c * r]), R = [.155, .125, .095, .07, .048];
        for (let j = 0; j < 3; j++) { d.bone(`arm${i}${j}`, j ? `arm${i}${j - 1}` : 'body', P[j]); d.cap(`arm${i}${j}`, P[j], P[j + 1], R[j], R[j + 1], o, { k: j ? .05 : .1 }); } d.cap(`arm${i}2`, P[3], P[4], R[3], R[4], o, { k: .04 });
      }
      d.eyes([.56, -.02, .84], .15, '#6a3f86', '#12081a'); d.smile([[.07, .9, .4], [.035, .876, .42], [0, .87, .42]]);
    },
    frag: `float r=length(p.xz); float under=smoothstep(.02,.1,(.86-r*.56)-p.y)*step(.24,r)*step(p.y,.72); float n=N(p*1.7),m=N(p*.6); c=mix(vec3(.74,.11,.10),vec3(.90,.24,.17),smoothstep(.32,.66,m*.6+n*.4)); c*=mix(.8,1.15,smoothstep(.6,1.6,p.y));
      float v=vor(p*6.); c=mix(c,vec3(.95,.55,.34),smoothstep(.34,.42,v)*.6*(1.-under)*smoothstep(1.2,1.4,p.y-p.z*.2)); c=mix(c,vec3(.98,.62,.48),under*.8); hg=N(p*1.7)*.003;`
  };
  DEF.horse = {
    th: 'ม้าน้ำ', food: 'กุ้งตัวจิ๋ว', foodKind: 'shrimp', foodH: .9, scale: .98, eat: .66, pic: [.98, 4.6], skin: true, swim: 'horse', home: .6, cheek: [.72, -.26, .7], cheekR: .07, cheekC: '1.,.30,.16', np: [1.2, 0], hp: [1.4, .04],
    make(d) {
      const y = '#eeb02e', w = '#f7d983';
      d.ell('body', [0, .98, 0], [.235, .29, .24], y); d.ell('body', [0, .92, .11], [.2, .23, .19], w, { k: .1 }); d.cap('neck', [0, 1.2, -.03], [0, 1.42, .0], .135, .125, y, { k: .1 });
      d.ell('head', [0, 1.47, .08], [.285, .265, .275], y); d.cap('head', [0, 1.41, .3], [0, 1.39, .44], .095, .07, y, { k: .1 }); d.ell('head', [0, 1.388, .47], [.082, .078, .05], w, { k: .05 });
      for (const [z, h, l] of [[.12, 1.735, .075], [.01, 1.765, .09], [-.1, 1.725, .075]]) d.ell('head', [0, h, z], [.05, l, .055], '#e07d22', { k: .06 }); for (let i = 0; i < 4; i++) d.ell(i < 2 ? 'neck' : 'body', [0, 1.36 - i * .13, -.17 - (i > 1 ? .035 * i - .02 : 0)], [.03, .035, .055], '#e07d22', { k: .05 });
      const T = [[0, .76, -.02], [0, .52, -.07], [0, .3, .0]]; T.forEach((p, i) => d.bone('tail' + (i + 1), i ? 'tail' + i : 'body', p));
      d.cap('tail1', T[0], T[1], .15, .105, y, { k: .1 }); d.cap('tail2', T[1], T[2], .105, .08, y, { k: .06 }); const Q = [T[2], [0, .2, .14], [0, .22, .29], [0, .34, .35], [0, .42, .27], [0, .385, .19]]; for (let i = 0; i < 5; i++) d.cap('tail3', Q[i], Q[i + 1], .08 - i * .011, .069 - i * .011, y, { k: .02 });
      d.fan('body', [0, 1.12, -.21], [0, .84, -.21], [[0, 1.24, -.36], [0, 1.1, -.46], [0, .92, -.46], [0, .78, -.34]], '#f7cf6a', '#e07d22', 1);
      d.sym(s => { const n = s > 0 ? 'L' : 'R'; d.bone('ear' + n, 'head', [.24 * s, 1.42, -.04]); d.fan('ear' + n, [.25 * s, 1.5, -.05], [.23 * s, 1.37, -.05], [[.38 * s, 1.58, -.14], [.45 * s, 1.45, -.18], [.36 * s, 1.31, -.13]], '#f7cf6a', '#e07d22', 1); });
      d.eyes([.68, .14, .76], .108, '#7a4a1c', '#1c0d04'); d.smile([[.045, 1.385, .5], [.022, 1.37, .52], [0, 1.366, .525]]);
    },
    frag: `float n=N(p*1.2); float neck=smoothstep(1.27,1.17,p.y); float k=p.y*46.+p.z*mix(6.,20.,smoothstep(.34,.2,p.y)); float r=sin(k); c*=mix(1.,.74+.3*smoothstep(-.7,.5,r),neck); c=mix(c,vec3(.95,.42,.08),smoothstep(.52,.72,n)*.3*neck); float v=vor(p*16.); c=mix(c,vec3(1.,.9,.62),smoothstep(.45,.62,v)*.65*neck); hg=smoothstep(-.8,.6,r)*.009*neck+n*.004;`
  };
  DEF.seal = {
    th: 'ลูกแมวน้ำ', food: 'ปลาทู', foodKind: 'fish', foodH: .42, scale: 1.05, eat: 1.12, pic: [.78, 4.4], swim: 'seal', home: .4, cheek: [.66, -.24, .72], cheekR: .1, cheekC: '1.,.42,.44', np: [.7, .18], hp: [.76, .32], density: 5,
    make(d) {
      const w = '#e9ebe8', g = '#c9ced0';
      d.ell('body', [0, .63, -.06], [.38, .35, .45], w, { fur: .055 }); d.ell('body', [0, .64, -.36], [.29, .27, .4], w, { fur: .055, k: .16 }); d.cap('neck', [0, .7, .2], [0, .82, .42], .27, .25, w, { fur: .055, k: .14 });
      d.ell('head', [0, .94, .44], [.405, .36, .35], w, { fur: .045 }); d.sym(s => { d.ell('head', [.2 * s, .83, .54], [.19, .15, .18], w, { fur: .045 }); d.ell('head', [.062 * s, .835, .775], [.09, .066, .065], '#f7f5ef', { fur: .016, k: .05 }); }); d.ell('head', [0, .775, .73], [.085, .045, .065], w, { fur: .02, k: .06 });
      d.bone('tail1', 'body', [0, .64, -.5]); d.bone('tail2', 'tail1', [0, .63, -.76]); d.bone('tail3', 'tail2', [0, .62, -.94]); d.cap('tail1', [0, .64, -.5], [0, .63, -.76], .22, .14, w, { fur: .045, k: .16 }); d.cap('tail2', [0, .63, -.76], [0, .62, -.95], .14, .09, w, { fur: .035 });
      d.sym(s => { const n = s > 0 ? 'L' : 'R'; d.ell('tail3', [.11 * s, .62, -1.08], [.085, .035, .19], g, { fur: .02, k: .06, rot: [0, -.42 * s, 0] }); d.bone('ear' + n, 'body', [.3 * s, .5, .16]); d.ell('ear' + n, [.45 * s, .43, .08], [.25, .05, .12], g, { fur: .022, k: .08, rot: [0, .6 * s, -.35 * s] }); });
      d.eyes([.56, .07, .82], .135, '#3a2a22', '#080403'); d.nose(.885, .04, '#2a2426'); d.mouth(); d.whiskers();
    },
    paint(c, x, y, z) { c.lerp(new THREE.Color('#a9b2b6'), smooth(.52, .78, cpuNoise(x * 7, y * 7, z * 7)) * .4 * smooth(.6, .8, y) * smooth(.5, .2, z)); }
  };
  /* แสงลายน้ำที่พลิ้วบนทุกพื้นผิว */
  const causScale = { value: 1 };
  function wet(m) {
    if (!m || !m.isMeshStandardMaterial || m.userData.wet) return m; m.userData.wet = 1; const key = m.customProgramCacheKey(), prev = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => { prev.call(m, s, r); s.uniforms.uCT = time; s.uniforms.uCS = causScale;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        uniform float uCT,uCS; float caus(vec2 q){vec2 p=mod(q,6.28318)-250.;vec2 i=p;float c=1.;for(int n=0;n<4;n++){float t=uCT*.5*(1.-3.5/float(n+1));i=p+vec2(cos(t-i.x)+sin(t+i.y),sin(t-i.y)+cos(t+i.x));c+=1./length(vec2(p.x/(sin(i.x+t)/.005),p.y/(cos(i.y+t)/.005)));}c=1.17-pow(c*.25,1.4);return pow(abs(c),8.);}`)
        .replace('#include <lights_fragment_begin>', 'vec3 cw=(-vViewPosition-viewMatrix[3].xyz)*mat3(viewMatrix)/uCS; float cau=.82+.5*min(caus((cw.xz+cw.y*vec2(.35,.5))*1.5),1.0);\n' + THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, geometry, directLight );', 'getDirectionalLightInfo( directionalLight, geometry, directLight ); directLight.color*=cau;'));
    }; m.customProgramCacheKey = () => 'wet' + key; return m;
  }

  /* ---------- ประกอบร่าง ---------- */
  function build(key, quality) {
    seed = 99;
    const D = DEF[key], ps = [], bones = {}, order = [], after = [];
    const bone = (n, par, pos) => { const b = new THREE.Bone(); b.name = n; bones[n] = b; b.userData = { rest: V(...pos), par }; order.push(n); };
    const earIn = [];
    let eye, noseP = null;
    const ox = {
      bone,
      ell(b, c, r, col, o = {}) {
        const p = { t: 0, b, c, r, col: new THREE.Color(col), k: o.k || .11, fur: o.fur ?? .065, w: col.startsWith('#f') ? 1 : 0, cut: o.cut };
        if (o.rot) p.m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...o.rot)).elements.slice();
        ps.push(p); return p;
      },
      cap(b, a, c, ra, rb, col, o = {}) { ps.push({ t: 1, b, a, b2: 0, ra, rb, col: new THREE.Color(col), k: o.k || .1, fur: o.fur ?? .065, w: col.startsWith('#f') ? 1 : 0, bone: b }); const p = ps[ps.length - 1]; p.b = c; return p; },
      sym(f) { f(1); f(-1); },
      ears(type, a, b, ra, rb, th, col, inner) {
        for (const s of [1, -1]) {
          const n = 'ear' + (s > 0 ? 'L' : 'R'), A = [a[0] * s, a[1], a[2]], B = [b[0] * s, b[1], b[2]];
          bone(n, 'head', A);
          const c = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2], L = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
          const tilt = -Math.atan2(B[0] - A[0], B[1] - A[1]), lean = Math.atan2(B[2] - A[2], Math.abs(B[1] - A[1]) + 1e-3);
          const fur = { cone: .025, flop: .07, long: .03, round: .06, fan: .001 }[type];
          if (type === 'cone') {
            for (let i = 0; i <= 5; i++) { const t = i / 5; ox.ell(n, [lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)], [lerp(ra, rb, t), .07, lerp(th, .024, t)], col, { fur, k: .05, rot: [0, 0, -tilt] }); }
          } else if (type === 'fan') {
            ox.ell(n, c, [ra * 1.08, .36, th], col, { fur, k: .06, rot: [0, .5 * s, -.12 * s] });
            ox.ell(n, [c[0] + .05 * s, c[1] - .16, c[2]], [.2, .25, th], col, { fur, k: .08, rot: [0, .5 * s, .3 * s] });
          } else ox.ell(n, c, [Math.max(ra, rb), L / 2 + rb * .8, th], col, { fur, k: .05, rot: [type === 'flop' ? .1 : -lean, type === 'flop' ? -.9 * s : 0, -tilt] });
          earIn.push({ n, A, B, ra, rb, type, inner: new THREE.Color(inner) });
        }
      },
      tail(pts, r, col, fur) { for (let i = 0; i < 3; i++) { bone('tail' + (i + 1), i ? 'tail' + i : 'body', pts[i]); ox.cap('tail' + (i + 1), pts[i], pts[i + 1], r * (1 - i * .08), r * (.92 - i * .08), col, { fur, k: .06 }); } },
      eyes(dir, r, i, dk) { eye = { dir, r, i, dk }; },
      nose(y, r, c) { noseP = { y, r, c }; },
      fan(b, p, q, tips, c, e, wave = 0) { after.push(['fan', b, p, q, tips, c, e, wave]); }, smile(pts) { after.push(['smile', pts]); },
      mouth() { after.push('mouth'); }, whiskers() { after.push('whiskers'); }, tongue() { after.push('tongue'); }, tusk() { after.push('tusk'); }, beak() { after.push('beak'); },
      nail(b, x, z) { after.push(['nail', b, x, z]); }, webfoot(n, x) { after.push(['web', n, x]); }
    };
    bone('body', null, [0, .75, 0]);
    bone('neck', 'body', [0, ...D.np]); bone('head', 'neck', [0, ...D.hp]);
    D.make(ox);
    ps.forEach(p => { if (p.t === 1) p.bn = p.bone; else p.bn = p.b; });
    order.forEach((n, i) => { const b = bones[n], u = b.userData; b.position.copy(u.rest); if (u.par) { b.position.sub(bones[u.par].userData.rest); bones[u.par].add(b); } u.i = i; });

    /* ผิว */
    const s = quality > .7 ? .029 : .036;
    const { P, T } = mesh(ps, [-1.12, .05, -1.45], [1.12, 1.95, 1.3], s);
    const nv = P.length / 3, Nr = new Float32Array(nv * 3), Cl = new Float32Array(nv * 3), Fu = new Float32Array(nv * 4), SI = new Uint16Array(nv * 4), SW = new Float32Array(nv * 4);
    const hc = ps.find(p => p.bn === 'head'), HC = V(...hc.c);
    const march = (o, dir) => { const p = o.clone(); for (let i = 0; i < 80; i++) { const f = field(ps, p.x, p.y, p.z); if (f < .001) break; p.addScaledVector(dir, Math.max(f * .6, .001)); } return p; };
    const eyesP = [1, -1].map(sg => { const v = V(eye.dir[0] * sg, eye.dir[1], eye.dir[2]).normalize(); const p = march(HC.clone().addScaledVector(v, .8), v.clone().negate()); return { p, n: v, sg }; });
    const front = (x, y) => march(V(x, y, 1.5), V(0, 0, -1));
    const ck = D.cheek ? march(HC.clone().addScaledVector(V(...D.cheek).normalize(), .8), V(...D.cheek).normalize().negate()) : null; D.cheekP = ck && [ck.x, ck.y, ck.z].map(v => v.toFixed(3)).join(',');
    D.eyeP = [eyesP[0].p.x, eyesP[0].p.y, eyesP[0].p.z].map(v => v.toFixed(3)).join(',');
    const NP = noseP ? front(0, noseP.y) : HC.clone().add(V(0, -.05, .3));
    const col = new THREE.Color(), w = new Float32Array(order.length), tmp = V(0, 0, 0);
    for (let v = 0; v < nv; v++) {
      let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], g;
      for (let q = 0; q < 3; q++) { g = grad(ps, x, y, z); const f = field(ps, x, y, z) / Math.max(.3, g.lengthSq()); x -= g.x * clamp(f, -.02, .02); y -= g.y * clamp(f, -.02, .02); z -= g.z * clamp(f, -.02, .02); }
      P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
      g = grad(ps, x, y, z).normalize(); g.toArray(Nr, v * 3);
      w.fill(0); col.setRGB(0, 0, 0); let cw = 0, fur = 0, bw = 0;
      for (const p of ps) {
        const q = Math.max(0, primDist(p, x, y, z)), a = Math.exp(-q / .045), c = Math.exp(-q / .022) + 1e-9, i = bones[p.bn].userData.i;
        w[i] = Math.max(w[i], a); cw += c; col.r += p.col.r * c; col.g += p.col.g * c; col.b += p.col.b * c; fur += p.fur * c; bw += p.w * c;
      }
      col.multiplyScalar(1 / cw); fur /= cw; bw /= cw;
      D.paint?.(col, x, y, z, { w: bw });
      for (const e of earIn) {
        const ex = x - e.A[0], ey = y - e.A[1], bx = e.B[0] - e.A[0], by = e.B[1] - e.A[1], L2 = bx * bx + by * by;
        const t = (ex * bx + ey * by) / L2, side = Math.abs(ex * by - ey * bx) / Math.sqrt(L2), R = lerp(e.ra, e.rb, clamp(t, 0, 1));
        if (e.type !== 'flop' && g.z > .3 && w[bones[e.n].userData.i] > .75) { const k = smooth(.72, .4, side / R) * smooth(-.05, .2, t) * smooth(1.15, .85, t) * smooth(.3, .6, g.z); col.lerp(e.inner, k * .9); fur *= 1 - k * .6; }
      }
      for (const e of eyesP) { const dd = e.p.distanceTo(tmp.set(x, y, z)) / eye.r; col.lerp(new THREE.Color('#1d120d'), smooth(1.16, .98, dd) * .7); fur *= smooth(.9, 2.3, dd) * .95 + .05; }
      if (noseP) fur *= smooth(.8, 2, NP.distanceTo(tmp.set(x, y, z)) / noseP.r);
      if (D.skin) fur = 0; col.toArray(Cl, v * 3);
      const isHead = w[bones.head.userData.i] > .5 && y > HC.y - .3;
      if (isHead) tmp.set(x, y, z).sub(NP).normalize(); else tmp.set(x * .3, -.55, -.85).normalize();
      tmp.addScaledVector(g, -tmp.dot(g));
      Fu.set([tmp.x, tmp.y, tmp.z, fur], v * 4);
      const top = [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 4), sum = top.reduce((a, i) => a + w[i] ** 2, 0);
      top.forEach((i, q) => { SI[v * 4 + q] = i; SW[v * 4 + q] = w[i] ** 2 / sum; });
    }
    const attrs = g => {
      g.setIndex(T); const A = (n, a, k) => g.setAttribute(n, new THREE.BufferAttribute(a, k));
      A('position', new Float32Array(P), 3); A('normal', Nr, 3); A('color', Cl, 3); A('aFur', Fu, 4); A('skinIndex', SI, 4); A('skinWeight', SW, 4); return g;
    };
    const group = new THREE.Group(), base = new THREE.SkinnedMesh(attrs(new THREE.BufferGeometry()), furMaterial(D, false, eye.r.toFixed(3)));
    const sk = new THREE.Skeleton(order.map(n => bones[n]));
    base.add(bones.body); base.updateMatrixWorld(true); base.bind(sk); base.castShadow = true; base.receiveShadow = true; base.frustumCulled = false; group.add(base);
    const layers = D.skin ? 5 : quality > .7 ? 22 : 13, ig = attrs(new THREE.InstancedBufferGeometry());
    ig.setAttribute('aLayer', new THREE.InstancedBufferAttribute(new Float32Array(layers).map((_, i) => (i + 1) / layers), 1)); ig.instanceCount = layers;
    const fur = D.skin ? new THREE.Group() : new THREE.SkinnedMesh(ig, furMaterial(D, true)); if (!D.skin) fur.bind(sk, base.bindMatrix); fur.frustumCulled = false; fur.receiveShadow = true; group.add(fur);

    /* ตา จมูก ปาก */
    const at = (bn, o, p) => { o.position.copy(p).sub(bones[bn].userData.rest); bones[bn].add(o); return o; };
    const gloss = (c, r = .25) => new THREE.MeshPhysicalMaterial({ color: c, roughness: r, clearcoat: .8, clearcoatRoughness: .15 });
    const tex = eyeTexture(eye.i, eye.dk), lids = [];
    for (const e of eyesP) {
      const h = new THREE.Group(), r = eye.r;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), new THREE.MeshPhysicalMaterial({ map: tex, roughness: .12, clearcoat: 1, clearcoatRoughness: .02, envMapIntensity: .4 }));
      const hl = new THREE.Mesh(new THREE.SphereGeometry(r * .17, 12, 10), new THREE.MeshBasicMaterial({ color: '#ffffff' })); hl.scale.setScalar(1.45); hl.position.set(r * .3, r * .4, r * .82);
      const h2 = hl.clone(); h2.scale.setScalar(.75); h2.position.set(-r * .28, -r * .3, r * .91);
      const at0 = e.p.clone().addScaledVector(e.n, .02), cc = col.clone(); let best = 9;
      for (let v = 0; v < nv; v++) { const dd = Math.abs(Math.hypot(P[v * 3] - at0.x, P[v * 3 + 1] - at0.y - r * 1.9, P[v * 3 + 2] - at0.z)); if (dd < best) { best = dd; cc.fromArray(Cl, v * 3); } }
      const lid = new THREE.Mesh(new THREE.SphereGeometry(r * 1.07, 24, 12, 0, 7, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: D.skin ? cc.offsetHSL(0, .12, -.02) : cc.multiplyScalar(.85), roughness: .6, side: THREE.DoubleSide }));
      lid.rotation.x = -1.25; lid.userData.hl = [hl, h2]; lids.push(lid); h.add(ball, hl, h2, lid);
      at('head', h, e.p.clone().addScaledVector(e.n, -r * .66));
      h.rotation.order = 'YXZ'; h.rotation.y = Math.atan2(e.n.x, e.n.z) * .72; h.rotation.x = -e.n.y * .3;
    }
    if (noseP) {
      const g = new THREE.SphereGeometry(noseP.r, 24, 18), q = g.attributes.position;
      for (let i = 0; i < q.count; i++) { const yy = q.getY(i) / noseP.r; q.setX(i, q.getX(i) * (1.12 + yy * .38)); q.setY(i, q.getY(i) * .78); q.setZ(i, q.getZ(i) * .7); }
      g.computeVertexNormals(); const m = new THREE.Mesh(g, gloss(noseP.c, .35)); at('head', m, NP.clone().add(V(0, 0, .004)));
    }
    const tube = (pts, r, m, bn, seg = 14) => { const p0 = pts[0].clone(), g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => p.clone().sub(p0))), seg, r, 6); return at(bn, new THREE.Mesh(g, m), p0); };
    let jaw = null;
    for (const a of after) {
      const k = Array.isArray(a) ? a[0] : a;
      if (k === 'mouth') {
        const m = new THREE.MeshStandardMaterial({ color: '#4a2a22', roughness: .8 }), r = noseP.r, y = noseP.y - r * .7, f = (x, yy) => front(x, yy).add(V(0, 0, .013));
        tube([f(0, y), f(0, y - r * .8)], .0055, m, 'head');
        for (const sg of [1, -1]) tube([f(0, y - r * .75), f(r * .55 * sg, y - r * 1.25), f(r * 1.3 * sg, y - r * 1.1), f(r * 1.75 * sg, y - r * .7)], .0055, m, 'head');
      }
      if (k === 'whiskers') {
        const m = new THREE.MeshStandardMaterial({ color: '#fffaf0', roughness: .4, transparent: true, opacity: .8 });
        for (const sg of [1, -1]) for (let i = 0; i < 4; i++) { const p = front(.085 * sg, noseP.y - .045 - i * .016); tube([p, p.clone().add(V(.16 * sg, .035 - i * .02, .02)), p.clone().add(V(.33 * sg, .03 - i * .045, -.05))], .0018, m, 'head'); }
      }
      if (k === 'smile') { const m = new THREE.MeshStandardMaterial({ color: '#33160f', roughness: .7 }), cy = a[1][a[1].length - 1][1] + .1, pr = (x, y, z) => { const dir = V(x, y - cy, Math.max(0, .3 - Math.abs(x) * 2)).normalize(); return march(V(x, y, z).addScaledVector(dir, .25), dir.clone().negate()).addScaledVector(dir, .002); }; const L = a[1].map(p => pr(...p)); const full = a[1][0][0] * a[1][a[1].length - 1][0] < 0 ? L : [...L, ...L.slice(0, -1).reverse().map(p => V(-p.x, p.y, p.z))]; tube(full, .006, m, 'head', 40); }
      if (k === 'fan') {
        const [, b, p, q, tips, c, e, wv] = a, nu = 9, nt = 56, A = V(...p), Q = V(...q), cv = new THREE.CatmullRomCurve3(tips.map(t => V(...t))), P2 = [], K2 = [], U2 = [], I2 = [], c1 = new THREE.Color(c), c2 = new THREE.Color(e), cc = c1.clone();
        const nn = Q.clone().sub(A).cross(cv.getPoint(.5).sub(A)).normalize(), rays = 13, o0 = bones[b].userData.rest;
        for (let i = 0; i <= nt; i++) for (let j = 0; j <= nu; j++) { const v = i / nt, u = j / nu, bp = A.clone().lerp(Q, v), t = cv.getPoint(v), ry = Math.cos(v * rays * 6.283), o = bp.lerp(t, u * (1 - .025 * (1 - ry))).addScaledVector(nn, (ry * .005 + Math.sin(v * 9) * .018) * u).sub(o0); P2.push(o.x, o.y, o.z); U2.push(u, v); cc.copy(c1).multiplyScalar(.82 + .2 * ry * u + .1 * u).lerp(c2, smooth(.74, .86, u)); K2.push(cc.r, cc.g, cc.b); if (i < nt && j < nu) { const w = i * (nu + 1) + j; I2.push(w, w + 1, w + nu + 1, w + 1, w + nu + 2, w + nu + 1); } }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P2, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U2, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(K2, 3)); g.setIndex(I2); g.computeVertexNormals();
        const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .42, envMapIntensity: .6 }); m.onBeforeCompile = s => { s.uniforms.uT = time; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', `vec3 transformed=position+normal*sin(uT*${wv ? '16.' : '5.'}-uv.y*${wv ? '14.' : '6.'}-uv.x*2.)*uv.x*${wv ? '.022' : '.03'};`); }; m.customProgramCacheKey = () => 'fan' + wv;
        const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; bones[b].add(o);
      }
      if (k === 'tongue') { const g = new THREE.SphereGeometry(.05, 16, 12); g.scale(.8, .28, 1.15); jaw = new THREE.Mesh(g, gloss('#e0787a', .4)); at('head', jaw, front(0, noseP.y - .135).add(V(0, -.012, .0))); jaw.rotation.x = .75; }
      if (k === 'tusk') for (const sg of [1, -1]) { const m = new THREE.MeshPhysicalMaterial({ color: '#fff6e0', roughness: .35, clearcoat: .4 }), g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, 0, 0), V(.02 * sg, -.05, .1), V(.03 * sg, -.04, .2)]), 14, .028, 10), q = g.attributes.position; for (let i = 0; i < q.count; i++) { const z = clamp(q.getZ(i) / .2, 0, 1); q.setX(i, lerp(q.getX(i), .03 * sg * z, z * .8)); q.setY(i, lerp(q.getY(i), -.045 * z, z * .8)); } g.computeVertexNormals(); at('head', new THREE.Mesh(g, m), V(.15 * sg, 1.0, .73)); }
      if (k === 'beak') {
        const m = gloss('#ee8a24', .45);
        const mk = (sy, l) => { const g = new THREE.SphereGeometry(1, 28, 18), q = g.attributes.position; for (let i = 0; i < q.count; i++) { let x = q.getX(i), y = q.getY(i), z = q.getZ(i); const t = clamp((z + 1) / 2, 0, 1); x *= .105 + .03 * Math.sin(t * 3); y = y * lerp(.08, .022, t) * sy + (sy > .8 ? Math.max(0, t - .7) * .06 : 0); z = z * l; q.setXYZ(i, x, y, z); } g.computeVertexNormals(); return new THREE.Mesh(g, m); };
        const b1 = mk(1, .19); at('head', b1, V(0, 1.045, .56)); jaw = mk(.6, .165); at('head', jaw, V(0, 1.005, .545));
        for (const sg of [1, -1]) { const h = new THREE.Mesh(new THREE.SphereGeometry(.009, 8, 8), new THREE.MeshStandardMaterial({ color: '#6b3608' })); h.scale.z = 2; at('head', h, V(.04 * sg, 1.104, .585)); }
      }
      if (k === 'nail') for (const q of [-1, 0, 1]) { const m = new THREE.Mesh(new THREE.SphereGeometry(.04, 14, 10), new THREE.MeshStandardMaterial({ color: '#d9cbbb', roughness: .5 })); m.scale.set(.95, .95, .45); at(a[1], m, V(a[2] + q * .078, .05, a[3] - Math.abs(q) * .03)); m.rotation.y = q * .45; }
      if (k === 'web') {
        const m = new THREE.MeshStandardMaterial({ color: '#ee8a24', roughness: .55 }), [, n, x] = a;
        const mm = (g, b, p) => { const o = new THREE.Mesh(g, m); o.castShadow = true; return at(b, o, p); };
        mm(new THREE.CylinderGeometry(.036, .032, .2, 10), 'H' + n + 'u', V(x, .24, .02)); mm(new THREE.CylinderGeometry(.032, .034, .15, 10), 'H' + n + 'l', V(x, .09, .02));
        for (const q of [-1, 0, 1]) { const t = new THREE.CapsuleGeometry(.024, .16, 4, 8); t.rotateX(Math.PI / 2); t.translate(0, 0, .09); const o = mm(t, 'H' + n + 'l', V(x, .026, .02)); o.rotation.y = q * .42; }
        const w1 = new THREE.CircleGeometry(.19, 12, Math.PI / 2 - .5, 1); w1.rotateX(-Math.PI / 2); w1.scale(1, 1, -1); const wm = new THREE.Mesh(w1, m.clone()); wm.material.side = 2; at('H' + n + 'l', wm, V(x, .03, .02));
      }
    }
    group.traverse(o => o.material && wet(o.material)); group.scale.setScalar(D.scale);

    /* ---------- การเคลื่อนไหว ---------- */
    let ph = 0, amt = 0, eatA = 0, joy = 0, t = rnd() * 9, blink = 2, look = 0, lookT = 0; const B = bones, R = (n, x, y, z) => B[n] && B[n].rotation.set(x || 0, y || 0, z || 0);
    const bodyY = B.body.position.y;
    const api = {
      key, group, def: D, fur, lookYaw: 0,
      shells(k) { ig.instanceCount = Math.max(5, Math.round(layers * k)); },
      update(dt, st) { // st: {speed, eat, joy, calm}
        t += dt; const mv = st.speed > 0, sp = st.speed / D.scale;
        amt = lerp(amt, mv ? 1 : 0, 1 - Math.exp(-dt * (mv ? 14 : 18))); eatA = lerp(eatA, st.eat ? 1 : 0, 1 - Math.exp(-dt * 4)); joy = lerp(joy, st.joy ? 1 : 0, 1 - Math.exp(-dt * 5));
        const calm = st.calm ? .45 : 1, br = Math.sin(t * 1.7) * .012;
        lookT -= dt; if (lookT < 0) { lookT = 1.5 + rnd() * 3; look = (rnd() - .5) * .5; }
        api.lookYaw = lerp(api.lookYaw, mv ? 0 : clamp((st.face || 0) + look * .5, -.8, .8), 1 - Math.exp(-dt * 4));
        blink -= dt; const bl = blink < .16 ? Math.sin(clamp(blink / .16, 0, 1) * Math.PI) : 0; if (blink < 0) blink = 2.5 + rnd() * 3; lids.forEach(l => { l.rotation.x = -1.25 + Math.max(bl, joy * .3) * 1.8; const o = l.rotation.x < -.55; l.userData.hl.forEach(h => h.visible = o); });
        const w = D.swim, rate = { fish: 13, dolphin: 8.5, seal: 8.5, turtle: 5, octo: 6, horse: 5 }[w]; ph += dt * lerp(1.9, rate * clamp(sp / 1.8, .55, 1.25), amt);
        const A = lerp(.32, 1, amt) * (.7 + .3 * calm), s1 = Math.sin(ph), s2 = Math.sin(ph - .9), s3 = Math.sin(ph - 1.8), ly = api.lookYaw, chew = Math.sin(t * 9) * .05 * eatA, bob = Math.sin(t * 1.3) * .035 * (1 - amt * .6) + Math.abs(Math.sin(t * 4)) * .16 * joy * calm;
        let bx = 0, by = 0, bz = joy * Math.sin(t * 4) * .22 * calm, dy = bob, hx = chew, hy = ly * .5, sc = 1 + br;
        if (w === 'fish') { by = ly * .55 - s1 * .09 * A; hy = ly * .15; R('tail1', 0, s2 * .3 * A); R('tail2', 0, s3 * .5 * A); const f = Math.sin(t * 7) * .3; R('earL', 0, f + .2, f * .5); R('earR', 0, -f - .2, -f * .5); bx = eatA * .3; dy -= eatA * .05; }
        else if (w === 'dolphin' || w === 'seal') { bx = s1 * .06 * A + eatA * .26; by = ly * .4; dy += s1 * .025 * A - eatA * .04; hx += -s1 * .05 * A + eatA * .12 - joy * .15; R('tail1', s2 * .24 * A); R('tail2', s3 * .34 * A); R('tail3', Math.sin(ph - 2.5) * .5 * A); const f = Math.sin(ph * .5) * .16 * A; R('earL', 0, f, f + .05); R('earR', 0, -f, -f - .05); }
        else if (w === 'turtle') { const u = Math.sin(ph), v = Math.cos(ph); R('earL', v * .35 * A, -u * .1 * A - .0, u * .62 * A + .05); R('earR', v * .35 * A, u * .1 * A, -u * .62 * A - .05); R('HL', 0, u * .22 * A, .05); R('HR', 0, u * .22 * A, -.05); dy += -u * .035 * A; bx = v * .03 * A + eatA * .12 - .04 * (1 - eatA); by = ly * .3; hx += eatA * .4 - joy * .2; hy = ly * .7; }
        else if (w === 'octo') { const pu = Math.sin(ph); for (let i = 0; i < 8; i++) { const a = (i + .5) / 8 * 6.2832, ax = V(Math.cos(a), 0, -Math.sin(a)); for (let j = 0; j < 3; j++) { const q = Math.sin(ph - j * .8 + (1 - amt) * i * 1.3); B[`arm${i}${j}`].quaternion.setFromAxisAngle(ax, q * [.16, .24, .32][j] * A + amt * .06 - joy * (j ? .2 : .45) * (.7 + .3 * Math.sin(t * 6 + i)) - eatA * (Math.cos(a) > .5 ? .22 * (1 + Math.sin(t * 5 + i)) : 0)); } } dy += -pu * .06 * A; sc = 1 + pu * .035 * A; bx = amt * .2 + eatA * .22; by = ly * .5; }
        else { bx = amt * .2 + eatA * .1 + Math.sin(t * 1.1) * .04; by = ly * .6; dy += Math.sin(ph) * .035 * A; hx += eatA * .1 - bx * .5; R('tail1', s1 * .07 * A - .05); R('tail2', s2 * .1 * A); R('tail3', s3 * .16 * A); const f = Math.sin(t * 15) * .3; R('earL', 0, f, 0); R('earR', 0, -f, 0); }
        B.body.position.y = bodyY + dy; B.body.rotation.set(bx, by, bz); B.body.scale.set(sc, 2 - sc, 1);
        R('neck', hx * .5, hy * .4); R('head', hx * .5, hy * .6, Math.sin(t * .8) * .03 * (w === 'fish' ? 0 : 1));
      }
    };
    return api;
  }
  return { DEF, build, wet, causScale, mesh, time, noise3, rnd, lerp, clamp, smooth, cpuNoise, keys: ['clown', 'turtle', 'dolphin', 'octo', 'horse', 'seal'] };
})();
