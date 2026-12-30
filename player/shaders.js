// Fragment shaders. Every one is a pure function of its uniforms, so frame N
// looks identical no matter which render worker draws it.
const COMMON = `#version 300 es
precision highp float;
uniform vec2 res; uniform float t; uniform vec3 gold, hot, cool; uniform vec4 a, b;
out vec4 frag;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float hash3(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float noise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float s=0.,k=.5; for(int i=0;i<4;i++){ s+=k*noise(p); p=p*2.03+7.1; k*=.5; } return s; }
mat2 rot(float x){ float c=cos(x),s=sin(x); return mat2(c,-s,s,c); }
vec3 sky(vec3 d){
  vec3 col=vec3(0.);
  for(int i=0;i<3;i++){ float s=28.+float(i)*26.; vec3 q=d*s, id=floor(q); float h=hash3(id+float(i)*17.);
    if(h>.965){ vec3 c=id+.5+.5*(vec3(hash3(id+1.),hash3(id+2.),hash3(id+3.))-.5);
      float r=length(q-c); col+=mix(cool,vec3(1,.9,.75),hash3(id+5.))*smoothstep(.2,0.,r)*(h-.96)*32.; } }
  float band=exp(-pow(dot(d,normalize(vec3(.25,1.,.35)))*2.6,2.));
  float n=fbm(d*3.2+3.), m=fbm(d*7.+n*2.);
  col+=band*(mix(cool*.28,gold*.7,n)*pow(m,1.6)*1.1)+cool*.035*n;
  return col;
}
vec3 tone(vec3 c){ float m=max(c.r,max(c.g,c.b))+1e-5, k=1.-exp(-m*1.05); c=c/m*k; c=mix(c,vec3(k),smoothstep(.72,1.,k)*.75); return pow(c,vec3(.88)); }
`;

export const SHADERS = {
  // a = distance, tilt, roll, disk amount   b = sky gain, orbit angle, bright galaxy behind
  blackhole: COMMON + `
vec4 disk(vec3 p, vec3 v){
  float r=length(p.xz); if(r<2.7||r>12.) return vec4(0.);
  float w=2.6/pow(r,1.5), ang=atan(p.z,p.x), dens=0.;
  // Two overlapping phases hide the winding-up of the swirl.
  for(int i=0;i<2;i++){ float ph=fract(t*.12+float(i)*.5), k=1.-abs(2.*ph-1.);
    float an=ang+w*(ph-.5)*16.; dens+=k*fbm(vec3(cos(an)*r*.75,sin(an)*r*.75,r*1.9+float(i)*9.)); }
  dens=smoothstep(.26,.78,dens)*smoothstep(2.7,3.3,r)*smoothstep(12.,6.,r);
  float beta=.62*sqrt(2.7/r); vec3 dir=normalize(vec3(-p.z,0.,p.x));
  float dop=pow(1./(1.+beta*dot(dir,normalize(v))),3.);
  float heat=pow(2.9/r,1.25);
  vec3 c=mix(hot*.75,gold,smoothstep(.2,.6,heat)); c=mix(c,vec3(1.,.95,.86),smoothstep(.6,1.05,heat));
  return vec4(c*(.35+3.4*heat)*dens*clamp(dop,.22,3.2), clamp(dens*1.5,0.,.95));
}
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*res)/res.x; uv=rot(a.z)*uv;
  float ct=cos(a.y),st=sin(a.y),co=cos(b.y),so=sin(b.y);
  vec3 ro=a.x*vec3(ct*so,st,ct*co), f=-normalize(ro), rt=normalize(cross(f,vec3(0,1,0))), up=cross(rt,f);
  vec3 v=normalize(f*1.05+uv.x*rt+uv.y*up), p=ro; vec3 hv=cross(p,v); float h2=dot(hv,hv);
  vec3 col=vec3(0.); float vis=1.; bool fell=false; float glow=0.;
  for(int i=0;i<170;i++){
    float r=length(p); if(r<1.){fell=true;break;} if(r>a.x+14.&&dot(p,v)>0.) break;
    float dt=clamp(.1*r,.025,1.1); if(abs(p.y)<.6&&r<13.) dt=min(dt,.35);
    v+=-1.5*h2*p/pow(r,5.)*dt; vec3 q=p+v*dt;
    glow+=dt*exp(-abs(p.y)*2.2)*smoothstep(12.,3.,r)*.012;
    if(p.y*q.y<0.&&a.w>0.){ vec4 d=disk(mix(p,q,p.y/(p.y-q.y)),v)*a.w; col+=vis*d.rgb; vis*=1.-d.a; if(vis<.03)break; }
    p=q;
  }
  if(!fell){ vec3 d=normalize(v); col+=vis*sky(d)*b.x;
    // A galaxy directly behind the hole: gravity smears it into an Einstein ring.
    if(b.z>0.){ vec2 g=vec2(dot(d,rt),dot(d,up)); float q=length(g), an=atan(g.y,g.x);
      if(dot(d,f)>0.) col+=vis*b.z*(vec3(1.,.93,.8)*exp(-q*q*1500.)*1.5+mix(gold,cool,smoothstep(.05,.3,q))*exp(-q*11.)*(.12+.8*pow(.5+.5*sin(an*2.+q*26.+t*.6),2.))); } }
  col+=glow*hot*a.w*.7;
  frag=vec4(tone(col),1.);
}`,
  // a = travel, twist, centre x, centre y   b = brightness, darkness of core
  tunnel: COMMON + `
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*res)/res.x-a.zw; float r=length(uv)+1e-4, an=atan(uv.y,uv.x);
  float z=.42/r+a.x; an+=a.y*(.3/(r+.12))+t*.1;
  vec3 dir=vec3(cos(an),sin(an),0.);
  float n=fbm(vec3(dir.xy*2.3,z*.55)), m=fbm(vec3(dir.xy*6.,z*1.4+n*2.));
  float streak=pow(noise(vec3(dir.xy*26.,z*.32)),7.)*3.2;
  float ring=pow(.5+.5*sin(z*3.+n*5.),14.);
  vec3 c=mix(cool*.12,hot,smoothstep(.35,.8,n))*pow(m,1.5)*1.7+gold*streak+gold*ring*.35*m;
  c*=smoothstep(b.y,b.y+.55,r)*b.x; c+=hot*exp(-abs(r-b.y-.03)*26.)*.55*b.x+gold*exp(-abs(r-b.y-.015)*95.)*b.x;
  frag=vec4(tone(c),1.);
}`,
  // a = radius, spin, ocean level, cloud amount   b = sun angle, y offset
  planet: COMMON + `
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*res)/res.x-vec2(0.,b.y); float r=length(uv), R=a.x;
  vec3 L=normalize(vec3(cos(b.x),.35,sin(b.x))); vec3 c=sky(normalize(vec3(uv,1.2)));
  float halo=exp(-max(r-R,0.)*11./R)*smoothstep(-.7,.8,dot(normalize(vec3(uv,.15)),L));
  if(r<R){ vec3 n=vec3(uv,sqrt(R*R-r*r))/R; vec3 q=n; q.xz=rot(a.y)*q.xz;
    float h=fbm(q*2.3+4.), e=h-fbm((q+L*.04)*2.3+4.); float land=smoothstep(a.z,a.z+.03,h);
    vec3 g=mix(mix(cool*.12,cool*.6,h),mix(hot*.45,gold*.8,smoothstep(.45,.7,h)),land);
    float d=max(dot(n,L)+e*2.*land,0.); float cl=smoothstep(.5,.72,fbm(q*3.6+vec3(t*.05,9.,0.)))*a.w;
    vec3 night=gold*land*pow(noise(q*38.),9.)*5.*smoothstep(.1,-.25,dot(n,L));
    float spec=pow(max(dot(reflect(-L,n),vec3(0,0,1)),0.),40.)*(1.-land)*.8;
    c=mix(g,vec3(1.),cl)*d*1.5+spec+night+cool*pow(1.-n.z,3.)*max(dot(n,L)+.3,0.)*1.5;
  } else c+=cool*halo*.75;
  frag=vec4(tone(c),1.);
}`,
};

export class GL {
  constructor(w, h) {
    this.canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const gl = this.gl = this.canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });
    if (!gl) throw new Error('WebGL2 is not available in this browser');
    this.programs = {};
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  program(name) {
    if (this.programs[name]) return this.programs[name];
    const { gl } = this, p = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, '#version 300 es\nlayout(location=0) in vec2 p; void main(){ gl_Position=vec4(p,0,1); }'],
      [gl.FRAGMENT_SHADER, SHADERS[name]]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    return (this.programs[name] = p);
  }
  draw(name, t, palette, a, b = [0, 0, 0, 0]) {
    const { gl, canvas } = this, p = this.program(name), u = (n) => gl.getUniformLocation(p, n);
    gl.useProgram(p);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u('res'), canvas.width, canvas.height);
    gl.uniform1f(u('t'), t);
    for (const k of ['gold', 'hot', 'cool']) gl.uniform3fv(u(k), rgb(palette[k]).map((x) => (x / 255) ** 1.6));
    gl.uniform4f(u('a'), ...a);
    gl.uniform4f(u('b'), ...[...b, 0, 0, 0, 0].slice(0, 4));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas;
  }
}

export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
