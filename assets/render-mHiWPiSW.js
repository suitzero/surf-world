import{S as we}from"./prng-MTJuWSAa.js";const lt=(n,e,t=n)=>({arity:[1,1],doc:t,eval:([o])=>e(o),glsl:([o])=>`${n}(${o})`}),It=(n,e,t)=>({arity:[2,1/0],doc:t,eval:o=>o.reduce((s,r)=>e(s,r)),glsl:o=>`(${o.join(` ${n} `)})`}),Jt=(n,e)=>({arity:[2,1/0],doc:n,eval:t=>t.reduce((o,s)=>e(o,s)),glsl:t=>t.reduce((o,s)=>`${n}(${o}, ${s})`)}),ct={"+":It("+",(n,e)=>n+e,"sum"),"-":{arity:[1,1/0],doc:"difference; negation with one argument",eval:n=>n.length===1?-n[0]:n.reduce((e,t)=>e-t),glsl:n=>n.length===1?`(-${n[0]})`:`(${n.join(" - ")})`},"*":It("*",(n,e)=>n*e,"product"),"/":It("/",(n,e)=>n/e,"quotient"),mod:{arity:[2,2],doc:"remainder with the sign of the divisor",eval:([n,e])=>n-e*Math.floor(n/e),glsl:([n,e])=>`mod(${n}, ${e})`},min:Jt("min",Math.min),max:Jt("max",Math.max),sin:lt("sin",Math.sin,"sine of radians"),cos:lt("cos",Math.cos,"cosine of radians"),tan:lt("tan",Math.tan,"tangent of radians"),abs:lt("abs",Math.abs),sqrt:lt("sqrt",Math.sqrt),floor:lt("floor",Math.floor)},Lt={pi:Math.PI,tau:2*Math.PI},ke={op:"time",args:[]};function le(n,e){const[t,o]=ct[n].arity;if(e>=t&&e<=o)return null;const s=t===o?`${t}`:`at least ${t}`;return`'${n}' takes ${s} argument(s), got ${e}`}function St(n,e){return e.every(t=>typeof t=="number")?ct[n].eval(e):{op:n,args:e}}function xt(n,e){return typeof n=="number"?n:n.op==="time"?e:ct[n.op].eval(n.args.map(t=>xt(t,e)))}function wt(n){if(typeof n=="number")return!0;if(!n||typeof n!="object")return!1;const{op:e,args:t}=n;return typeof e!="string"||!Array.isArray(t)?!1:e==="time"?t.length===0:Object.hasOwn(ct,e)&&le(e,t.length)===null&&t.every(wt)}const Ot=[{name:"black",rgb:[0,0,0]},{name:"dark-blue",rgb:[29,43,83]},{name:"dark-purple",rgb:[126,37,83]},{name:"dark-green",rgb:[0,135,81]},{name:"brown",rgb:[171,82,54]},{name:"dark-gray",rgb:[95,87,79]},{name:"light-gray",rgb:[194,195,199]},{name:"white",rgb:[255,241,232]},{name:"red",rgb:[255,0,77]},{name:"orange",rgb:[255,163,0]},{name:"yellow",rgb:[255,236,39]},{name:"green",rgb:[0,228,54]},{name:"blue",rgb:[41,173,255]},{name:"lavender",rgb:[131,118,156]},{name:"pink",rgb:[255,119,168]},{name:"peach",rgb:[255,204,170]}],ot=Ot.map(n=>n.name),Ae=ot.indexOf("white");function Me(n,e,t){let o=0,s=1/0;for(let r=0;r<Ot.length;r++){const[a,i,c]=Ot[r].rgb,l=(n-a)**2+(e-i)**2+(t-c)**2;l<s&&(s=l,o=r)}return o}function fe(n){if(typeof n=="string"){const e=ot.indexOf(n);if(e<0)throw new Error(`Unknown color '${n}'`);return e}return Me(n[0]*255,n[1]*255,n[2]*255)}const Ut={cost:{type:"number",min:0,constant:!0,doc:"budget needed to draw this node"},fallback:{type:"node",doc:"cheaper geometry to draw when the budget is below :cost"}},Mt=n=>({type:"vec3",default:n,nonZero:!0,doc:"direction, need not be unit length"}),$={sphere:{category:"primitive",children:[0,0],doc:"ball",params:{radius:{type:"number",default:1,positive:!0,unit:"length",sample:[.2,1.5],doc:"radius"},center:{type:"vec3",default:[0,0,0],unit:"point",sample:[-1.5,1.5],doc:"center point"}}},box:{category:"primitive",children:[0,0],doc:"axis-aligned box at the origin",params:{size:{type:"vec3",default:[1,1,1],positive:!0,unit:"length",sample:[.1,1.5],doc:"HALF extents"}}},plane:{category:"primitive",children:[0,0],doc:"infinite half-space below the surface dot(p, normal) = -offset",params:{normal:{type:"vec3",default:[0,1,0],nonZero:!0,doc:"surface normal"},offset:{type:"number",default:0,unit:"length",sample:[.5,2],doc:"a floor at height y needs offset -y"}}},translate:{category:"transform",children:[1,1],doc:"move the child",params:{offset:{type:"vec3",default:[0,0,0],unit:"point",sample:[-2,2],doc:"displacement"}}},rotate:{category:"transform",children:[1,1],doc:"turn the child about an axis through the origin",params:{axis:Mt([0,1,0]),angle:{type:"number",default:0,sample:[-3.1,3.1],doc:"radians, counter-clockwise"}}},scale:{category:"transform",children:[1,1],doc:"resize the child uniformly",params:{factor:{type:"number",default:1,positive:!0,sample:[.4,1.6],doc:"scale factor"}}},repeat:{category:"transform",children:[1,1],doc:"copies of the child in a row, starting at the origin",params:{count:{type:"number",default:1,integer:!0,min:1,sample:[2,6],doc:"number of copies"},axis:Mt([1,0,0]),spacing:{type:"number",default:1,positive:!0,unit:"length",sample:[.5,2],doc:"distance between copies"}}},mirror:{category:"transform",children:[1,1],doc:"reflect the half of the child on the +axis side onto the other side",params:{axis:Mt([1,0,0])}},"radial-repeat":{category:"transform",children:[1,1],doc:"copies of the child around an axis; place the child off the axis, along +x for a y axis and along +y for an x or z axis",aliases:["radialRepeat"],params:{count:{type:"number",default:1,integer:!0,min:1,sample:[2,6],doc:"number of copies"},axis:Mt([0,1,0])}},union:{category:"csg",children:[1,1/0],doc:"all children together",params:{}},intersect:{category:"csg",children:[1,1/0],doc:"only where all children overlap",params:{}},subtract:{category:"csg",children:[1,1/0],doc:"first child minus all the others",params:{}},"smooth-union":{category:"csg",children:[1,1/0],doc:"union with a rounded seam",params:{k:{type:"number",default:.1,positive:!0,unit:"length",sample:[.1,.8],doc:"blend width"}}},material:{category:"modifier",children:[1,1],doc:"color the child; the innermost material wins",params:{color:{type:"color",default:"white",doc:"palette name, or [r g b] in 0..1"},roughness:{type:"number",default:.5,min:0,max:1,inert:!0,doc:"surface roughness"}}},refine:{category:"modifier",children:[1,1],doc:"level-of-detail switch between the child and :fallback",params:{}},scene:{category:"scene",children:[0,1/0],doc:"root of a program with a camera",params:{}},camera:{category:"scene-item",children:[0,0],doc:"viewpoint, looks at the origin; at most one, directly in scene",params:{position:{type:"vec3",default:[0,0,2.5],nonZero:!0,sample:[[-1.5,1.5],[-1,2],[2,3.5]],doc:"eye position"},fov:{type:"number",default:45,min:1,max:179,sample:[35,60],doc:"vertical field of view in degrees, top of the picture to the bottom"},fill:{type:"number",positive:!0,max:1,constant:!0,noSample:!0,doc:"move the camera along :position until the frame fills this fraction of the picture height"}}},light:{category:"scene-item",children:[0,0],inert:!0,doc:"light source, directly in scene",params:{color:{type:"color",default:"white",doc:"light color"},intensity:{type:"number",default:1,min:0,doc:"brightness"}}}},Pe=new Map(Object.entries($).flatMap(([n,e])=>(e.aliases??[]).map(t=>[t,n])));function mt(n){return Object.hasOwn($,n)?n:Pe.get(n)}function kt(n){return n.category!=="scene"&&n.category!=="scene-item"}function Vt(n,e){const t=mt(n);if(!t)return;const o=$[t];if(Object.hasOwn(o.params,e))return o.params[e];if(kt(o)&&Object.hasOwn(Ut,e))return Ut[e]}function j(n,e){return n.params[e]??Vt(n.type,e)?.default}function Ee(n,e){let t=Array.from({length:e.length+1},(o,s)=>s);for(let o=1;o<=n.length;o++){const s=[o];for(let r=1;r<=e.length;r++)s[r]=Math.min(t[r]+1,s[r-1]+1,t[r-1]+(n[o-1]===e[r-1]?0:1));t=s}return t[e.length]}function Xt(n,e){let t,o=3;for(const s of e){const r=Ee(n.slice(0,40).toLowerCase(),s.toLowerCase());r<o&&(t=s,o=r)}return t?`. Did you mean '${t}'?`:""}function Re(n){return`Unknown node '${n}'${Xt(n,Object.keys($))}`}function he(n,e){const t=$[n],o=[...Object.keys(t.params),...kt(t)?Object.keys(Ut):[]],s=o.length?`valid parameters: ${o.map(r=>`:${r}`).join(" ")}`:"it takes no parameters";return`Unknown parameter ':${e}' for '${n}' (${s})`}const Te=.001;function Le(n,e){const t=Vt(n.type,e),o=j(n,e);if(!t)return o;const s=r=>{if(typeof r=="number")return r;let a=r;return t.positive&&(a=St("max",[a,Te])),t.min!==void 0&&(a=St("max",[a,t.min])),t.max!==void 0&&(a=St("min",[a,t.max])),a};return t.type==="number"?s(o):t.type==="vec3"?o.map(s):o}function Qt(n,e){return typeof e!="number"?n.integer||n.constant?"must not depend on 'time'":null:Number.isFinite(e)?n.integer&&!Number.isInteger(e)?`must be a whole number, got ${e}`:n.positive&&e<=0?`must be greater than 0, got ${e}`:n.min!==void 0&&e<n.min?`must be at least ${n.min}, got ${e}`:n.max!==void 0&&e>n.max?`must be at most ${n.max}, got ${e}`:null:"must be a finite number"}function ue(n,e){const t=Array.isArray(e)&&e.length===3&&e.every(wt);switch(n.type){case"number":return wt(e)?Qt(n,e):"must be a number";case"vec3":{if(!t)return"must be a vector of 3 numbers like [x y z]";const o=e;for(const s of o){const r=Qt(n,s);if(r)return r}return n.nonZero&&o.every(s=>s===0)?"must not be the zero vector":null}case"color":return typeof e=="string"?ot.includes(e)?null:`has unknown color '${e}' (palette: ${ot.join(" ")})`:t?e.every(o=>typeof o=="number"&&o>=0&&o<=1)?null:"must have constant r g b between 0 and 1":"must be a palette name or [r g b]";case"node":return"must be a node"}}function me(n){const e=$[n.type],[t,o]=e.children;let s=0;for(let r=0;r<n.children.length;r++){const a=n.children[r],i=$[a.type];if(i.category==="scene")return{message:"'scene' is only allowed at the root",childIndex:r};if(i.category==="scene-item"&&n.type!=="scene")return{message:`'${a.type}' is only allowed directly inside 'scene'`,childIndex:r};if(a.type==="camera"&&++s>1)return{message:"'scene' takes at most one camera",childIndex:r}}if(n.children.length>o){const r=o===1?"; wrap them in (union ...)":"";return{message:`'${n.type}' takes at most ${o} child node(s)${r}`,childIndex:o}}return n.children.length<t?{message:`'${n.type}' needs at least ${t} child node(s)`}:n.params.cost===void 0!=(n.params.fallback===void 0)?{message:`'${n.type}' needs :cost and :fallback together`}:null}function Yt(n,e="root",t=!0){const o=(i,c=e)=>{throw new Error(`Invalid GFL AST at ${c}: ${i}`)};(!n||typeof n!="object"||typeof n.type!="string"||!Array.isArray(n.children)||!n.params||typeof n.params!="object")&&o("not a node");const s=mt(n.type)??o(Re(n.type));t&&$[s].category==="scene-item"&&o(`'${s}' cannot be the root`);for(const[i,c]of Object.entries(n.params)){if(c===void 0)continue;const l=Vt(s,i)??o(he(s,i));if(l.type==="node"){Yt(c,`${e}.${i}`,!1);const f=mt(c.type);kt($[f])||o(`:${i} must be geometry, got '${f}'`)}else{const f=ue(l,c);f&&o(`Parameter ':${i}' ${f}`)}}n.children.forEach((i,c)=>Yt(i,`${e}.${c}`,!1));const r={...n,type:s,children:n.children.map(i=>({...i,type:mt(i.type)}))},a=me(r);a&&o(a.message,a.childIndex===void 0?e:`${e}.${a.childIndex}`)}function Se(n,e){let t=n;for(;;)if(t.params.fallback&&e<t.params.cost)t=t.params.fallback;else if(t.type==="refine")t=t.children[0];else return t}const te={type:"camera",children:[],params:{},cost:0};function Ne(n){if(n.type!=="scene")return{camera:te,geometry:n};const e=n.children.find(o=>o.type==="camera")??te,t=n.children.filter(o=>o.type!=="camera"&&o.type!=="light");return t.length<=1?{camera:e,geometry:t[0]??null}:{camera:e,geometry:{type:"union",children:t,params:{},cost:0}}}const q=(n,e)=>n[0]*e[0]+n[1]*e[1]+n[2]*e[2],jt=(n,e)=>[n[1]*e[2]-n[2]*e[1],n[2]*e[0]-n[0]*e[2],n[0]*e[1]-n[1]*e[0]],Z=n=>{const e=Math.sqrt(q(n,n));return[n[0]/e,n[1]/e,n[2]/e]},J=(n,e,t)=>[n[0]+e[0]*t,n[1]+e[1]*t,n[2]+e[2]*t];function vt(n,e,t){const o=Math.cos(t);return J(J([n[0]*o,n[1]*o,n[2]*o],jt(e,n),Math.sin(t)),e,q(e,n)*(1-o))}function Dt(n,e,t,o){return{dist:e,material:()=>n,fromUnit:o,moveTo:(s,r)=>r.fromUnit(t(s))}}function ft(n,e,t,{distScale:o=1,copyAt:s=()=>0}={}){return{dist:r=>n.dist(e(r))*o,material:r=>n.material(e(r)),child:n,toWorld:t,moveTo:(r,a)=>{const i=a;return i.toWorld(n.moveTo(e(r),i.child),s(r))}}}function Wt(n,e,t){const o=Le(n,e);return Array.isArray(o)?o.map(s=>xt(s,t)):wt(o)?xt(o,t):o}function Nt(n,e,t,o){const s=Se(n,e),r=i=>Wt(s,i,t),a=()=>Nt(s.children[0],e,t,o);switch(s.type){case"sphere":{const[i,c,l]=r("center"),f=r("radius");return Dt(o,h=>{const d=h[0]-i,b=h[1]-c,p=h[2]-l;return Math.sqrt(d*d+b*b+p*p)-f},h=>[(h[0]-i)/f,(h[1]-c)/f,(h[2]-l)/f],h=>[h[0]*f+i,h[1]*f+c,h[2]*f+l])}case"box":{const[i,c,l]=r("size");return Dt(o,f=>{const h=Math.abs(f[0])-i,d=Math.abs(f[1])-c,b=Math.abs(f[2])-l,p=Math.max(h,0),u=Math.max(d,0),g=Math.max(b,0);return Math.sqrt(p*p+u*u+g*g)+Math.min(Math.max(h,d,b),0)},f=>[f[0]/i,f[1]/c,f[2]/l],f=>[f[0]*i,f[1]*c,f[2]*l])}case"plane":{const i=Z(r("normal")),c=r("offset");return Dt(o,l=>q(l,i)+c,l=>J(l,i,c),l=>J(l,i,-c))}case"translate":{const i=r("offset");return ft(a(),c=>[c[0]-i[0],c[1]-i[1],c[2]-i[2]],c=>J(c,i,1))}case"scale":{const i=r("factor");return ft(a(),c=>[c[0]/i,c[1]/i,c[2]/i],c=>[c[0]*i,c[1]*i,c[2]*i],{distScale:i})}case"rotate":{const i=Z(r("axis")),c=r("angle");return ft(a(),l=>vt(l,i,-c),l=>vt(l,i,c))}case"repeat":{const i=Z(r("axis")),c=r("spacing"),l=r("count")-1,f=h=>Math.min(Math.max(Math.floor(q(h,i)/c+.5),0),l);return ft(a(),h=>J(h,i,-f(h)*c),(h,d)=>J(h,i,d*c),{copyAt:f})}case"mirror":{const i=Z(r("axis")),c=l=>J(l,i,-2*q(l,i));return ft(a(),l=>q(l,i)<0?c(l):l,(l,f)=>f?c(l):l,{copyAt:l=>q(l,i)<0?1:0})}case"radial-repeat":{const i=Z(r("axis")),c=Z(jt(Math.abs(i[1])<.999?[0,1,0]:[1,0,0],i)),l=jt(i,c),f=2*Math.PI/r("count"),h=d=>Math.floor(Math.atan2(q(d,c),q(d,l))/f+.5);return ft(a(),d=>vt(d,i,h(d)*f),(d,b)=>vt(d,i,-b*f),{copyAt:h})}case"material":return Nt(s.children[0],e,t,fe(r("color")));case"union":case"intersect":case"subtract":case"smooth-union":return s.children.map(i=>Nt(i,e,t,o)).reduce(Fe[s.type](r("k")));default:throw new Error(`No interpretation for node '${s.type}'`)}}const Pt=(n,e)=>(t,o)=>{const s=r=>e(t.dist(r),o.dist(r));return{a:t,b:o,dist:r=>n(t.dist(r),o.dist(r)),material:r=>(s(r)?o:t).material(r),moveTo:(r,a)=>s(r)?o.moveTo(r,a.b):t.moveTo(r,a.a)}},Fe={union:()=>Pt((n,e)=>Math.min(n,e),(n,e)=>e<n),intersect:()=>Pt((n,e)=>Math.max(n,e),(n,e)=>e>n),subtract:()=>Pt((n,e)=>Math.max(n,-e),(n,e)=>-e>n),"smooth-union":n=>Pt((e,t)=>{const o=Math.min(Math.max(.5+.5*(t-e)/n,0),1);return t*(1-o)+e*o-n*o*(1-o)},(e,t)=>t<e)};function ze(n,{budget:e=1/0,time:t=0}={}){Yt(n);const{camera:o,geometry:s}=Ne(n);return{field:s&&Nt(s,e,t,Ae),camera:{position:Wt(o,"position",t),fov:Wt(o,"fov",t)}}}class it extends Error{line;column;constructor(e,t,o){super(`${e} at line ${t}, column ${o}`),this.name="ParseError",this.line=t,this.column=o}}const Ve=/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/,ee=200;function $e(n){const e=[];let t=1,o=1,s=0;const r=()=>{n[s]===`
`?(t++,o=1):o++,s++};for(;s<n.length;){const a=n[s],i={line:t,column:o};if(/\s/.test(a))r();else if(a===";")for(;s<n.length&&n[s]!==`
`;)r();else if(a==="("||a==="[")e.push({type:"LPAREN",value:a,...i}),r();else if(a===")"||a==="]")e.push({type:"RPAREN",value:a,...i}),r();else if(a==='"'){let c="";for(r();s<n.length&&n[s]!=='"';)c+=n[s],r();if(s>=n.length)throw new it("Unterminated string literal",i.line,i.column);r(),e.push({type:"STRING",value:c,...i})}else{let c="";for(;s<n.length&&!/[\s()[\]";]/.test(n[s]);)c+=n[s],r();c.startsWith(":")?e.push({type:"KEYWORD",value:c.slice(1),...i}):e.push({type:Ve.test(c)?"NUMBER":"SYMBOL",value:c,...i})}}return{tokens:e,end:{line:t,column:o}}}function Ie(n){const{tokens:e,end:t}=$e(n);if(e.length===0)throw new it("Empty program",t.line,t.column);let o=0;function s(a){const i=e[o++],{line:c,column:l}=i;switch(i.type){case"NUMBER":return{kind:"number",value:Number(i.value),line:c,column:l};case"SYMBOL":return{kind:"symbol",value:i.value,line:c,column:l};case"STRING":return{kind:"string",value:i.value,line:c,column:l};case"KEYWORD":return{kind:"keyword",value:i.value,line:c,column:l};case"RPAREN":throw new it(`Unexpected '${i.value}'`,c,l)}if(a>=ee)throw new it(`Program is nested deeper than ${ee} levels`,c,l);const f=i.value,h=f==="("?")":"]",d=[];for(;o<e.length&&e[o].type!=="RPAREN";)d.push(s(a+1));if(o>=e.length)throw new it(`Unterminated '${f}'`,c,l);const b=e[o++];if(b.value!==h)throw new it(`Expected '${h}', got '${b.value}'`,b.line,b.column);return{kind:"list",open:f,items:d,line:c,column:l}}const r=[];for(;o<e.length;)r.push(s(0));return r}const De=/^[+0-7-]*$/,Ce=/^[0-7]*$/;function _e(n){return De.test(n)}function Be(n){let e="";for(const t of n)if(t==="+"||t==="-")e+=t;else{const o=Number(t);for(let s=2;s>=0;s--)e+=o&1<<s?"+":"-"}return e}function Oe(n){return Ce.test(n)}function Ue(n){let e=0,t=1,o=!1;for(let s=0;s<n.length;s++)s>0&&n[s]!==n[s-1]&&(o=!0),o&&(t/=2),e+=n[s]==="+"?t:-t;return e}function Xe(n,e){return n.slice(0,Math.max(e,Math.min(1,n.length)))}const de={center:[0,0,0],half:1};function Ye(n){return[n&1?1:-1,n&2?1:-1,n&4?1:-1]}function je(n){const e=[0,0,0];let t=.5;for(const o of n){const s=Ye(Number(o));for(let r=0;r<3;r++)e[r]+=s[r]*t;t/=2}return e}function We(n,e=de){const t=je(n);return[0,1,2].map(o=>e.center[o]+e.half*t[o])}const Ft=n=>typeof n=="number",Et=n=>Array.isArray(n)&&n.length===3&&n.every(Ft);function qe(n){return{min:[0,1,2].map(e=>Math.min(...n.map(t=>t.min[e]))),max:[0,1,2].map(e=>Math.max(...n.map(t=>t.max[e])))}}function He(n){return{min:[0,1,2].map(e=>Math.max(...n.map(t=>t.min[e]))),max:[0,1,2].map(e=>Math.min(...n.map(t=>t.max[e])))}}function rt(n){const e=()=>{const t=n.children.map(rt);return t.every(o=>o!==null)?t:null};switch(n.type){case"sphere":{const t=j(n,"center"),o=j(n,"radius");return!Et(t)||!Ft(o)?null:{min:t.map(s=>s-o),max:t.map(s=>s+o)}}case"box":{const t=j(n,"size");return Et(t)?{min:t.map(o=>-o),max:[...t]}:null}case"plane":{const t=j(n,"normal"),o=j(n,"offset");if(!Et(t)||!Ft(o)||t[0]!==0||t[2]!==0||!(t[1]>0))return null;const s=-o/t[1];return{min:[-1/0,-1/0,-1/0],max:[1/0,s,1/0]}}case"translate":{const t=j(n,"offset"),o=rt(n.children[0]);return!Et(t)||!o?null:{min:o.min.map((s,r)=>s+t[r]),max:o.max.map((s,r)=>s+t[r])}}case"scale":{const t=j(n,"factor"),o=rt(n.children[0]);return!Ft(t)||!o?null:{min:o.min.map(s=>s*t),max:o.max.map(s=>s*t)}}case"material":return rt(n.children[0]);case"refine":return rt(n.children[0]);case"union":case"smooth-union":{const t=e();return t&&qe(t)}case"intersect":{const t=e();return t&&He(t)}case"subtract":return rt(n.children[0]);default:return null}}const Ge=n=>n.min.map((e,t)=>(e+n.max[t])/2);function ne(n){return .5/Math.tan(n*Math.PI/360)}const at={size:1e4,depth:400,steps:2e5},Ke=/^[A-Za-z_][\w-]*$/;function x(n,e){throw new it(n,e.line,e.column)}function Q(n){return n.kind==="list"?n.open==="("?"a (...) form":"a [...] vector":n.kind==="keyword"?`':${n.value}'`:`'${n.value}'`}function H(n){return n.kind==="list"&&n.items.length>0?n.items[0]:n}function Ze(n){return mt(n)!==void 0||Object.hasOwn(ct,n)||Object.hasOwn(Lt,n)||ot.includes(n)||["time","let","define","frame","on","fill"].includes(n)}function Ct(n){return(n.kind!=="symbol"||!Ke.test(n.value))&&x(`Expected a name, got ${Q(n)}`,n),Ze(n.value)&&x(`'${n.value}' is a built-in name and cannot be redefined`,n),n.value}class Je{steps=0;frame=de;camera=null;depth;constructor(e={}){this.depth=e.depth??1/0}extent=new WeakMap;track(e,t,o){let s=1,r=0;for(const a of t.flat()){const i=a&&typeof a=="object"?this.extent.get(a):void 0;s+=i?.size??0,r=Math.max(r,i?.depth??0)}return s>at.size&&x(`Program expands to more than ${at.size} nodes`,o),r>=at.depth&&x(`Program is nested deeper than ${at.depth} levels after expansion`,o),this.extent.set(e,{size:s,depth:r+1}),e}evaluate(e,t,o){switch(++this.steps>at.steps&&x("Program takes too long to expand",e),o>at.depth&&x(`Calls are nested deeper than ${at.depth} levels`,e),e.kind){case"number":return{kind:"number",value:e.value};case"string":return{kind:"string",value:e.value};case"keyword":return x(`Unexpected ${Q(e)}`,e);case"symbol":return this.lookup(e.value,e,t)}if(e.open==="[")return{kind:"vector",value:e.items.map(l=>this.number(l,t,o+1))};const[s]=e.items;if(!s||s.kind!=="symbol")return x(s?`Expected a name after "(", got ${Q(s)}; vectors are written [x y z]`:"Empty ()",e);const r=s.value;if(r==="let")return this.letForm(e,t,o);if(r==="frame")return this.frameForm(e,t,o);if(r==="on")return{kind:"node",value:this.onForm(e,t,o)};if(r==="fill")return{kind:"node",value:this.fillForm(e,t,o)};if(r==="define")return x("'define' is only allowed at the top level, before the scene",s);const a=t.get(r);if(a)return this.call(r,a,e,t,o);if(Object.hasOwn(ct,r)){const l=e.items.slice(1).map(d=>this.number(d,t,o+1)),f=le(r,l.length);f&&x(f,s);const h=St(r,l);return typeof h!="number"?{kind:"number",value:this.track(h,l,e)}:Number.isFinite(h)?{kind:"number",value:h}:x(`(${r} ...) is not a finite number`,e)}const i=mt(r);if(i)return{kind:"node",value:this.nodeForm(i,e,t,o)};const c=Xt(r,[...Object.keys($),...Object.keys(ct),...t.keys()]);return x(`Unknown node '${r}'${c}`,s)}lookup(e,t,o){const s=o.get(e);return s?((s.kind==="self"||s.kind==="function")&&x(`'${e}' is a function; call it like (${e} ...)`,t),s):e==="time"?{kind:"number",value:ke}:e.startsWith("~")?{kind:"number",value:this.surreal(e,t)}:e.startsWith("@")?{kind:"vector",value:this.address(e,t)}:Object.hasOwn(Lt,e)?{kind:"number",value:Lt[e]}:ot.includes(e)?{kind:"string",value:e}:x(`Unknown name '${e}'${Xt(e,["time",...Object.keys(Lt),...o.keys()])}`,t)}surreal(e,t){const o=e.slice(1);if(o.includes(".")){/^[+-]?\d+\.\d+$/.test(o)||x(`Frame decimal '${e}' must look like ~0.6 or ~-1.25`,t);const s=o.indexOf("."),r=o.slice(0,s+1+Math.max(1,Math.min(this.depth,o.length)));return this.frame.half*Number(r)}return _e(o)||x(`Surreal literal '${e}' may only contain + - and the digits 0 to 7 after the ~`,t),this.frame.half*Ue(Xe(Be(o),this.depth))}address(e,t){const o=e.slice(1);return Oe(o)||x(`Address '${e}' may only contain the digits 0 to 7 after the @`,t),We(o.slice(0,this.depth),this.frame)}frameForm(e,t,o){const[s,...r]=e.items,a="'frame' is written (frame :at [x y z] :size half body)";let i=this.frame.center,c=this.frame.half;const l=new Set;let f=0;for(;f<r.length&&r[f].kind==="keyword";f+=2){const b=r[f],p=r[f+1];b.value!=="at"&&b.value!=="size"&&x(`Unknown parameter ':${b.value}' for 'frame' (valid parameters: :at :size)`,b),l.has(b.value)&&x(`Duplicate parameter ':${b.value}'`,b),l.add(b.value),(!p||p.kind==="keyword")&&x(`Expected value for parameter ':${b.value}'`,b);const u=this.evaluate(p,t,o+1);b.value==="at"?((u.kind!=="vector"||!u.value.every(g=>typeof g=="number"))&&x("Parameter ':at' must be a constant place like @35 or [x y z]",p),i=u.value):((u.kind!=="number"||typeof u.value!="number"||!(u.value>0))&&x("Parameter ':size' must be a constant number greater than 0",p),c=u.value)}const h=r[f];(!h||r.length>f+1)&&x(a,r[f+1]??s);const d=this.frame;this.frame={center:i,half:c};try{return this.evaluate(h,t,o+1)}finally{this.frame=d}}placed(e,t,o,s){return e.map(r=>{const a=this.node(r,t,o+1);kt($[a.type])||x(`'${s}' places geometry, got '${a.type}'`,H(r));const i=rt(a);return i||x(`'${s}' needs the size of this shape, which only constant spheres, boxes, floors, moves, scales, materials and CSG of them have (no rotate, repeat or time)`,H(r)),{node:a,box:i,form:r}})}wrap(e,t,o,s){const r={type:e,params:t,children:o,cost:1+o.reduce((a,i)=>a+i.cost,0)};return this.track(r,o,s)}onForm(e,t,o){const[s,...r]=e.items;r.length<2&&x("'on' is written (on support item ...): the items rest on top of the support",s);const[a,...i]=this.placed(r,t,o,"on"),c=a.box.max[1];Number.isFinite(c)||x("'on' needs a support with a top, like a box or a floor plane",H(a.form));const l=i.map(({node:f,box:h})=>{const d=c-h.min[1];return d===0?f:this.wrap("translate",{offset:[0,d,0]},[f],s)});return this.wrap("union",{},[a.node,...l],s)}fillForm(e,t,o){const[s,r,a,i]=e.items;(!r||!a||i)&&x("'fill' is written (fill fraction item), like (fill 0.33 ...) or (fill (/ 1 3) ...)",i??s);const c=this.number(r,t,o+1);(typeof c!="number"||!(c>0&&c<=1))&&x("The fraction in 'fill' must be a constant number above 0 and at most 1",r),this.camera||x("'fill' measures against the camera, so put (camera ...) before it in the scene",s);const[{node:l,box:f}]=this.placed([a],t,o,"fill"),h=f.max[1]-f.min[1];(!(h>0)||!Number.isFinite(h))&&x("'fill' needs an item with a finite height",H(a));const{position:d,fov:b}=this.camera,p=Ge(f),u=Math.hypot(...d),g=d.reduce((A,w,R)=>A+(p[R]-w)*(-w/u),0);g>0||x("'fill' needs the item in front of the camera",H(a));const k=ne(b),M=c*g/(k*h),v=p.map(A=>-A),m=this.wrap("translate",{offset:v},[l],s),y=this.wrap("scale",{factor:M},[m],s);return this.wrap("translate",{offset:p},[y],s)}number(e,t,o){const s=this.evaluate(e,t,o);return s.kind==="number"?s.value:x(`Expected a number, got ${Q(e)}`,e)}node(e,t,o){const r=e.kind==="symbol"||e.kind==="list"&&e.open==="("?this.evaluate(e,t,o):void 0;return r?.kind==="node"?r.value:x(`Expected a node like (sphere ...), got ${Q(e)}`,e)}letForm(e,t,o){const[s,r,a,i]=e.items;if(!r||r.kind!=="list"||!a||i)return x("'let' is written (let ((name value) ...) body)",i??s);const c=new Map(t);for(const l of r.items){(l.kind!=="list"||l.items.length!==2)&&x(`Expected a (name value) pair, got ${Q(l)}`,l);const f=Ct(l.items[0]);c.set(f,this.evaluate(l.items[1],c,o+1))}return this.evaluate(a,c,o+1)}call(e,t,o,s,r){const a=o.items[0];if(t.kind==="self")return x(`Function '${e}' cannot call itself`,a);if(t.kind!=="function")return x(`'${e}' is not a function; write it without parentheses`,a);const i=t.value;i.used=!0;const c=o.items.slice(1);c.length!==i.params.length&&x(`'${e}' takes ${i.params.length} argument(s) (${i.params.join(" ")}), got ${c.length}`,a);const l=new Map(i.env);return i.params.forEach((f,h)=>l.set(f,this.evaluate(c[h],s,r+1))),this.evaluate(i.body,l,r+1)}define(e,t){const[o,s,r,a]=e.items;if(!s||!r||a)return x("'define' is written (define name value) or (define (name param ...) body)",a??o);const i=s.kind==="list",c=i?s.items[0]??x("Expected a function name",s):s,l=Ct(c);t.has(l)&&x(`'${l}' is already defined`,c);const f=new Map(t);if(!i)return{env:f.set(l,this.evaluate(r,t,0))};const h=[];for(const b of s.items.slice(1)){const p=Ct(b);h.includes(p)&&x(`Duplicate parameter name '${p}'`,b),h.push(p)}const d={name:l,params:h,body:r,env:new Map(t).set(l,{kind:"self"}),used:!1};return{env:f.set(l,{kind:"function",value:d}),func:d}}param(e,t,o,s,r){if(t.type==="node"){const l=this.node(o,s,r);return kt($[l.type])||x(`Parameter ':${e}' must be geometry, got '${l.type}'`,H(o)),l}const a=this.evaluate(o,s,r);let i=a.kind==="self"?void 0:a.value;t.unit==="point"&&a.kind==="vector"&&o.kind==="list"&&(i=i.map((l,f)=>{const h=o.items[f];return h?.kind==="symbol"&&h.value.startsWith("~")&&typeof l=="number"?l+this.frame.center[f]:l}));const c=ue(t,i);return c&&x(`Parameter ':${e}' ${c}`,o),i}fitCamera(e,t){const o=e.position??$.camera.params.position.default;o.every(c=>typeof c=="number")||x("camera :fill needs a :position that does not depend on 'time'",t);const s=e.fov??$.camera.params.fov.default;typeof s!="number"&&x("camera :fill needs a :fov that does not depend on 'time'",t);const r=ne(s),a=2*this.frame.half*r/e.fill,i=Math.hypot(...o);e.position=o.map(c=>c/i*a)}nodeForm(e,t,o,s){const[r,...a]=t.items,i={},c=[],l=[];for(let d=0;d<a.length;d++){const b=a[d];if(b.kind==="keyword"){const p=b.value,u=Vt(e,p)??x(he(e,p),b);Object.hasOwn(i,p)&&x(`Duplicate parameter ':${p}'`,b);const g=a[++d];(!g||g.kind==="keyword")&&x(`Expected value for parameter ':${p}'`,b),i[p]=this.param(p,u,g,o,s+1)}else b.kind==="number"||b.kind==="string"?x(`Unexpected ${Q(b)} in '${e}'; parameters are written :name value`,b):(c.push(this.node(b,o,s+1)),l.push(b))}const f={type:e,children:c,params:i,cost:1+c.reduce((d,b)=>d+b.cost,0),qualityLevel:void 0,fallback:void 0,errorEstimate:void 0};if(e==="camera"&&i.fill!==void 0&&this.fitCamera(i,r),e==="camera"){const d=i.position??$.camera.params.position.default,b=i.fov??$.camera.params.fov.default;d.every(p=>typeof p=="number")&&typeof b=="number"&&(this.camera={position:d,fov:b})}const h=me(f);return h&&x(h.message,h.childIndex===void 0?r:H(l[h.childIndex])),this.track(f,[...Object.values(i),...c],r)}}function Qe(n){return n.kind==="list"&&n.items[0]?.kind==="symbol"&&n.items[0].value==="define"}function tn(n,e={}){const t=Ie(n),o=new Je(e);let s=new Map;const r=[];let a=0;for(;a<t.length;a++){const h=t[a];if(!Qe(h))break;const d=o.define(h,s);s=d.env,d.func&&r.push({func:d.func,at:H(h.items[1])})}const i=t[a]??x("Expected a scene after the definitions",t[t.length-1]),c=o.node(i,s,0),l=t[a+1];l&&x(`Unexpected ${Q(l)} after root node`,l),$[c.type].category==="scene-item"&&x(`'${c.type}' cannot be the root`,H(i));const f=r.find(({func:h})=>!h.used);return f&&x(`Function '${f.func.name}' is never used`,f.at),c}const yt=.1,dt=[150,0,100],W=1,pe=300,F=pe/W+1,pt=1.5625,nt=130,en=25,oe=-60,nn=new Set(["dark-gray","light-gray"].map(n=>ot.indexOf(n))),on=ot.indexOf("brown"),Rt=new Map;function Kn(n){const e=Rt.get(n);if(e)return e;const t=tn(n),o=[];ge(t,rn,!1,o);const s=be(t),r=s&&ze(s).field;if(!r)throw new Error("The program has no seabed: only timber or nothing at all");const a={...sn(r),beams:o};return a.structure=an(a.H,a.R)??cn(o,a.bed),Rt.size>24&&Rt.clear(),Rt.set(n,a),a}function sn(n){const e=new Float32Array(F*nt),t=new Float32Array(F*nt),o=[0,0,0];for(let r=0;r<nt;r++)for(let a=0;a<F;a++){o[0]=(a*W-dt[0])*yt,o[2]=((r-.5)*pt-dt[2])*yt;let i=en;for(let c=0;c<200;c++){o[1]=(i-dt[1])*yt;const l=n.dist(o)/yt;if(l<.005||(i-=Math.max(l,.01),i<oe))break}if(!(i>oe)){const[c,l]=[a*W,Math.round((r-.5)*pt)];throw new Error(`No ground under x = ${c}, z = ${l}: the seabed must cover x 0..${pe} and z 0..200 (add a plane)`)}e[r*F+a]=i,t[r*F+a]=nn.has(n.material(o))?1:0}const s=r=>(a,i)=>{const c=Math.min(F-1.001,Math.max(0,a/W)),l=Math.min(nt-1.001,Math.max(0,i/pt+.5)),f=Math.floor(c),h=Math.floor(l),[d,b]=[c-f,l-h],p=h*F+f;return(r[p]*(1-d)+r[p+1]*d)*(1-b)+(r[p+F]*(1-d)+r[p+F+1]*d)*b};return{bed:s(e),rock:s(t),H:e,R:t}}function an(n,e){const t=(p,u)=>n[p*F+u]>.3,o=(p,u)=>t(p,u)&&e[p*F+u]>.5;let s=0,r=0;for(let p=0;p<nt;p++){let u=F-1;for(let g=0;g<F;g++)if(t(p,g)){u=g;break}e[p*F+u]>.5||(s+=u*W,r++)}if(!r)return;s/=r;let a=1/0,i=-1;for(let p=0;p<nt;p++){let u=0;for(;u<F&&!o(p,u);)u++;let g=u;for(;g<F&&t(p,g);)g++;u<F&&(g-u)*W>=20&&g*W>=s-15&&u*W<a&&(a=u*W,i=p)}if(i<0||s-a<20)return;const c=Math.round((a+.1*(s-a))/W);let l=i,f=i;for(;l>0&&e[(l-1)*F+c]>.5;)l--;for(;f<nt-1&&e[(f+1)*F+c]>.5;)f++;const h=((l+f)/2-.5)*pt;let d=0;for(let p=Math.max(1,l-1);p<=Math.min(nt-1,f+1);p++){const[u,g]=[n[(p-1)*F+c],n[p*F+c]];u>0!=g>0&&(d=Math.max(d,Math.abs(u-g)/pt))}const b=d>1.5;return{kind:"jetty",tipX:a,endX:s,z:h,footprint:((f-l)/2+.6)*pt,reflect:b?{a:1,b:5.5,tan:5}:{a:.6,b:6.6,tan:Math.max(.05,d)},piles:[],deckY:0,halfWidth:0}}const rn={o:[dt[0],dt[1],dt[2]],axes:[[1,0,0],[0,1,0],[0,0,1]],s:1/yt};function K(n,e){const t=j(n,e);return Array.isArray(t)?t.map(o=>xt(o,0)):wt(t)?xt(t,0):t}const Kt=n=>n.type==="material"&&fe(j(n,"color"))===on;function be(n){if(Kt(n))return null;if(!n.children.length)return n;const e=n.children.map(be).filter(t=>t!==null);return e.some(t=>t.type!=="camera"&&t.type!=="light")?{...n,children:e}:null}function se(n,e){const t=[0,1,2].map(o=>n.o[o]+n.s*(n.axes[0][o]*e[0]+n.axes[1][o]*e[1]+n.axes[2][o]*e[2]));return{...n,o:t}}function ge(n,e,t,o){const s=t||Kt(n),r=a=>n.children.forEach(i=>ge(i,a,s,o));switch(n.type){case"translate":return r(se(e,K(n,"offset")));case"scale":return r({...e,s:e.s*K(n,"factor")});case"rotate":{const a=Z(K(n,"axis")),i=K(n,"angle"),c=[[1,0,0],[0,1,0],[0,0,1]].map(l=>{const f=vt(l,a,i);return[0,1,2].map(h=>e.axes[0][h]*f[0]+e.axes[1][h]*f[1]+e.axes[2][h]*f[2])});return r({...e,axes:c})}case"repeat":{const a=Z(K(n,"axis")),i=K(n,"spacing"),c=K(n,"count");if(!qt(n,s))return;if(c*n.children.length>2e3)throw new Error("Too many timber parts");for(let l=0;l<c;l++)r(se(e,a.map(f=>f*i*l)));return}case"box":if(s){if(o.length>=1500)throw new Error("Too many timber parts (at most 1500 boxes)");o.push({c:e.o,h:K(n,"size").map(a=>a*e.s),axes:e.axes})}return;case"scene":case"union":case"material":case"refine":return r(e);default:if(s)throw new Error(`Timber (brown) can only be boxes that are moved, turned, scaled or repeated, not '${n.type}'`);if(qt(n,!1))throw new Error(`Put timber (brown) outside '${n.type}'`)}}function qt(n,e){return e||Kt(n)||n.children.some(t=>qt(t,!1))}function cn(n,e){const t=[];for(const{c,h:l,axes:f}of n){const h=Math.abs(f[0][1])*l[0]+Math.abs(f[1][1])*l[1]+Math.abs(f[2][1])*l[2];Math.max(Math.abs(f[0][0])*l[0]+Math.abs(f[2][0])*l[2],Math.abs(f[0][2])*l[0]+Math.abs(f[2][2])*l[2])>1.5||c[1]+h<.5||c[1]-h>e(c[0],c[2])+1||c[2]>=0&&c[2]<200&&t.push({x:c[0],z:c[2]})}if(t.length<4)return;const o=t.map(c=>c.x),s=t.map(c=>c.z),[r,a]=[Math.min(...s),Math.max(...s)],i=n.reduce((c,l)=>l.h[0]*l.h[2]>c.h[0]*c.h[2]?l:c);return{kind:"pier",tipX:Math.min(...o),endX:Math.max(...o),z:(r+a)/2,footprint:0,piles:t,deckY:i.c[1],halfWidth:Math.max(i.h[2],(a-r)/2)}}const ln=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
; Yellow = sand, gray = rock, brown = timber above the water.

; Ground that passes through height y at x and climbs \`rise\` per metre toward the beach.
(define (ground x y rise)
  (translate :offset [x y 0] (plane :normal [(- rise) 1 0])))

; A low sand bank: the top of a very big ball, highest point at [x y z].
(define (bank x y z)
  (sphere :radius 900 :center [x (- y 900) z]))

(define seabed
  (material :color "yellow"
    (smooth-union :k 0.4
      (ground 0 -10 0.0415)
      (ground 236 0 (/ 1 12))
      (bank 165 -2.9 20)
      (bank 165 -2.9 150))))

(scene
  (camera :position [-14 12 17] :fov 50)
  (scale :factor 0.1 (translate :offset [-150 0 -100] seabed)))
`,fn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
; Yellow = sand, gray = rock, brown = timber above the water.

; Ground that passes through height y at x and climbs \`rise\` per metre toward the beach.
(define (ground x y rise)
  (translate :offset [x y 0] (plane :normal [(- rise) 1 0])))

(define wall-z 70)
; Pile of stones: flat crest 2.5 m up, sides 1 : 1.5, and the same slope at the tip.
(define (side dir)
  (translate :offset [0 2.5 (+ wall-z (* 3 dir))] (plane :normal [0 1 (* dir (/ 1 1.5))])))
(define stones
  (intersect
    (side 1)
    (side -1)
    (translate :offset [0 2.5 0] (plane))
    (translate :offset [151 2.5 0] (plane :normal [(/ -1 1.5) 1 0]))
    (translate :offset [246 0 0] (plane :normal [1 0 0]))))

; The current piles sand up on the exposed side only: a beach that steps out, and a bank.
(define (exposed sand)
  (intersect sand (translate :offset [0 0 wall-z] (plane :normal [0 0 -1]))))
(define fillet
  (exposed (translate :offset [224 0 wall-z] (plane :normal [(/ -1 12) 1 (/ 0.17 12)]))))
(define bank
  (translate :offset [136 -2.2 104]
    (intersect
      (plane :normal [-0.13 1 0.0715])
      (plane :normal [-0.13 1 -0.2])
      (plane :normal [0.05 1 0.004]))))
; Trench scoured along the stones, where the rip runs out.
(define trench
  (translate :offset [150 -5.6 87]
    (intersect (plane :normal [0.0415 -1 0.16]) (plane :normal [0.0415 -1 -0.16])
      (plane :normal [-1 0 0] :offset -30) (plane :normal [1 0 0] :offset -70))))

(define seabed
  (union
    (material :color "yellow"
      (smooth-union :k 0.3
        (subtract
          (union
            (intersect (ground 0 -10 0.0415) (ground 110 -5.435 0.03))   ; starved side: deeper
            (exposed (ground 0 -10 0.0415)))
          trench)
        (ground 240 0 (/ 1 12))
        fillet
        bank))
    (material :color "dark-gray" stones)))

(scene
  (camera :position [-14 12 17] :fov 50)
  (scale :factor 0.1 (translate :offset [-150 0 -100] seabed)))
`,hn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
; Yellow = sand, gray = rock, brown = timber above the water.

; Ground that passes through height y at x and climbs \`rise\` per metre toward the beach.
(define (ground x y rise)
  (translate :offset [x y 0] (plane :normal [(- rise) 1 0])))

; A pier lets waves through: timber is not part of the seabed.
(define piles
  (translate :offset [126 0 0]
    (repeat :count 16 :axis [1 0 0] :spacing 8
      (union
        (translate :offset [0 0 97] (box :size [0.28 6 0.28]))
        (translate :offset [0 0 103] (box :size [0.28 6 0.28]))
        (translate :offset [0 5.5 100] (box :size [0.2 0.3 4]))))))
(define deck
  (translate :offset [188 6 100]
    (union
      (box :size [64 0.2 4])
      (translate :offset [0 1.1 3.9] (box :size [64 0.06 0.06]))
      (translate :offset [0 1.1 -3.9] (box :size [64 0.06 0.06])))))

; Sand collects beside the piles and is scoured out under the deck.
(define (bank z)
  (translate :offset [142 -2.2 z]
    (intersect
      (plane :normal [-0.13 1 0.065])
      (plane :normal [-0.13 1 -0.065])
      (plane :normal [0.05 1 0.022])
      (plane :normal [0.05 1 -0.022]))))
(define trench
  (translate :offset [150 -4.8 100]
    (intersect (plane :normal [0.0415 -1 0.14]) (plane :normal [0.0415 -1 -0.14])
      (plane :normal [-1 0 0] :offset -35) (plane :normal [1 0 0] :offset -68))))

(define seabed
  (union
    (material :color "yellow"
      (union
        (subtract
          (smooth-union :k 0.3 (ground 0 -10 0.0415) (bank 72) (bank 128))
          trench)
        (ground 236 0 (/ 1 12))))
    (material :color "brown" (union piles deck))))

(scene
  (camera :position [-14 12 17] :fov 50)
  (scale :factor 0.1 (translate :offset [-150 0 -100] seabed)))
`,un=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
; Yellow = sand, gray = rock, brown = timber above the water.

; Ground that passes through height y at x and climbs \`rise\` per metre toward the beach.
(define (ground x y rise)
  (translate :offset [x y 0] (plane :normal [(- rise) 1 0])))

; Ledge at an angle to the swell: the outer end (small z) catches the wave first.
(define ledge
  (intersect
    (translate :offset [64 -10 0] (plane :normal [-0.8 1 0.6]))
    (translate :offset [0 -1.4 0] (plane))
    (translate :offset [216 0 0] (plane :normal [1 0 0]))))

(define seabed
  (union
    (material :color "yellow" (union (plane :offset 10) (ground 236 0 (/ 1 12))))
    (material :color "dark-gray" ledge)))

(scene
  (camera :position [-14 12 17] :fov 50)
  (scale :factor 0.1 (translate :offset [-150 0 -100] seabed)))
`,mn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
; Yellow = sand, gray = rock, brown = timber above the water.

; Ground that passes through height y at x and climbs \`rise\` per metre toward the beach.
(define (ground x y rise)
  (translate :offset [x y 0] (plane :normal [(- rise) 1 0])))

; One wall of the wedge: steep, sweeping back from the tip.
(define (wall sweep)
  (translate :offset [112 -10 100] (plane :normal [-0.9 1 (* 0.9 sweep)])))
(define reef
  (intersect
    (wall 1)
    (wall -1)
    (translate :offset [0 -1.3 0] (plane))      ; flat top 1.3 m down
    (translate :offset [212 0 0] (plane :normal [1 0 0]))))

(define seabed
  (union
    (material :color "yellow" (union (plane :offset 10) (ground 236 0 (/ 1 12))))
    (material :color "dark-gray" reef)))

(scene
  (camera :position [-14 12 17] :fov 50)
  (scale :factor 0.1 (translate :offset [-150 0 -100] seabed)))
`,dn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
; Yellow = sand, gray = rock, brown = timber above the water.

; Ground that passes through height y at x and climbs \`rise\` per metre toward the beach.
(define (ground x y rise)
  (translate :offset [x y 0] (plane :normal [(- rise) 1 0])))

; One side of a bar's nose: climbs shoreward, and its edge sweeps back by \`sweep\` per metre along z.
(define (nose sweep)
  (plane :normal [-0.16 1 (* 0.16 sweep)]))
; The bar behind it: slopes down toward the beach and away from the peak.
(define (tail drop)
  (plane :normal [0.09 1 drop]))
(define (horn z)
  (translate :offset [138 -1.5 z]
    (intersect (nose 1.1) (nose -1.1) (tail 0.03) (tail -0.03))))

; The gap at z = 100, dug by the water running back out.
(define rip-channel
  (translate :offset [150 -5.1 100]
    (intersect (plane :normal [0.0415 -1 0.16]) (plane :normal [0.0415 -1 -0.16])
      (plane :normal [-1 0 0] :offset -45) (plane :normal [1 0 0] :offset -45))))

(define seabed
  (material :color "yellow"
    (union
      (subtract
        (smooth-union :k 0.3 (ground 0 -10 0.0415) (horn 50) (horn 150))   ; two peaks
        rip-channel)
      (ground 236 0 (/ 1 12)))))

(scene
  (camera :position [-14 12 17] :fov 50)
  (scale :factor 0.1 (translate :offset [-150 0 -100] seabed)))
`,pn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
; Yellow = sand, gray = rock, brown = timber above the water.

; Ground that passes through height y at x and climbs \`rise\` per metre toward the beach.
(define (ground x y rise)
  (translate :offset [x y 0] (plane :normal [(- rise) 1 0])))

(define seabed
  (material :color "yellow"
    (union
      (ground 0 -10 0.0275)        ; deep almost to the sand
      (ground 236 0 (/ 1 8)))))    ; then a steep face

(scene
  (camera :position [-14 12 17] :fov 50)
  (scale :factor 0.1 (translate :offset [-150 0 -100] seabed)))
`,bn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
; Yellow = sand, gray = rock, brown = timber above the water.

; Ground that passes through height y at x and climbs \`rise\` per metre toward the beach.
(define (ground x y rise)
  (translate :offset [x y 0] (plane :normal [(- rise) 1 0])))

; A round rock shelf rising out of 13 m of water, 0.8 m under the surface on top.
(define shelf
  (intersect
    (sphere :radius 85 :center [224 -12 100])
    (translate :offset [0 -0.8 0] (plane))))

(define seabed
  (union
    (material :color "yellow" (union (plane :offset 13) (ground 236 0 (/ 1 12))))
    (material :color "dark-gray" shelf)))

(scene
  (camera :position [-14 12 17] :fov 50)
  (scale :factor 0.1 (translate :offset [-150 0 -100] seabed)))
`,gn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
; Yellow = sand, gray = rock, brown = timber above the water.

; Ground that passes through height y at x and climbs \`rise\` per metre toward the beach.
(define (ground x y rise)
  (translate :offset [x y 0] (plane :normal [(- rise) 1 0])))

; A smooth upright wall: the swell bounces off it and crosses the next part of itself.
(define wall
  (translate :offset [186 -5 40] (box :size [61 8 3.6])))

(define seabed
  (union
    (material :color "yellow"
      (union
        (ground 0 -10 0.0328)
        (ground 236 0 (/ 1 11))))
    (material :color "light-gray" wall)))

(scene
  (camera :position [-14 12 17] :fov 50)
  (scale :factor 0.1 (translate :offset [-150 0 -100] seabed)))
`,_=260,C=200,Zn=[{id:"beach",label:"Beach break (gentle)",note:"1:45 sand slope — waves crumble early (spilling), long whitewater ride"},{id:"sandbar",label:"Sandbar + rip channel",note:"bar breaks first, A-frame peaks either side of the rip, reform on the inside"},{id:"reef",label:"Reef peak (A-frame)",note:"steep reef wedge — hollow plunging peak peeling left and right"},{id:"point",label:"Point break",note:"reef edge angled to the swell — long, even right-hand peel"},{id:"slab",label:"Slab",note:"deep water hits a shallow ledge — thick, heaving, ultra-hollow barrel"},{id:"shorebreak",label:"Shorebreak / closeout",note:"steep uniform beach — the whole wave dumps at once (no peel)"},{id:"jetty",label:"Jetty (rock groyne)",note:"angled swell breaks on the bank beside the rocks and partly bounces off them; the other side is sheltered; a rip runs out along the wall",dir:14},{id:"wedge",label:"Wedge (reflecting wall)",note:"angled swell bounces off a smooth wall; where the bounced wave crosses the incoming one they add up into a peak that jacks up beside the wall and dumps on a steep beach",dir:30},{id:"pier",label:"Pier (on piles)",note:"waves pass between the piles; sand banks build on both sides and break first, the scoured channel under the deck stays deeper and drains as a rip"}],Jn={beach:ln,sandbar:dn,reef:mn,point:un,slab:bn,shorebreak:pn,jetty:fn,wedge:gn,pier:hn},E=128,vn=14,zt=9.81;function Ht(n,e){const t=Math.min(9,Math.max(3,.09*e)),o=1/Math.cosh(Math.max(-20,Math.min(20,n/t)));return o*o}const B=C/E;function V(n){return(n+.5)*B}function _t(n,e){const t=Math.max(e,.02),o=n*n*t/zt;return o/Math.pow(Math.tanh(Math.pow(o,.75)),2/3)/t}function yn(n){return Math.min(1.3,.78+1.6*n)}function xn(n,e){for(let t=0;t<E;t++){const o=t>0&&!n.dead[t-1]?t-1:t,s=t<E-1&&!n.dead[t+1]?t+1:t,r=s>o?(n.xc[s]-n.xc[o])/((s-o)*B):0;e[t]=Math.max(-2.5,Math.min(2.5,r))}}function Tt(n,e,t){const o=Math.min(1,Math.max(0,(t-n)/(e-n)));return o*o*(3-2*o)}class tt{constructor(e){this.bathy=e,this.nx=Math.ceil((_+20-tt.X0)/tt.DX)+1,this.data=new Float32Array(this.nx*E);for(let t=0;t<E;t++){const o=V(t);for(let s=0;s<this.nx;s++){const r=tt.X0+s*tt.DX;this.data[t*this.nx+s]=e.bed(Math.max(0,r),o)}}}static X0=-80;static DX=.5;nx;data;bed(e,t){const o=(t-tt.X0)/tt.DX;let s=Math.floor(o);if(s<0)return this.data[e*this.nx];if(s>=this.nx-1)return this.data[e*this.nx+this.nx-1];const r=o-s;return s+=e*this.nx,this.data[s]*(1-r)+this.data[s+1]*r}}class Qn{constructor(e,t,o=7){this.bathy=e,this.swell=t,this.table=new tt(e),this.rng=new we(o);const s=e.structure;if(s){for(let r=0;r<E;r++)Math.abs(V(r)-s.z)<s.footprint&&(this.onRocks[r]=1);s.footprint>0&&(this.wallSlice=[this.onRocks.indexOf(1)-1,this.onRocks.lastIndexOf(1)+1]);for(const r of s.piles)this.pilesAt[Math.min(E-1,Math.floor(r.z/B))].push(r.x)}}waves=[];table;t=0;nextSpawn=0;waveCount=0;rng;summaries=[];onsets=[];splashes=[];onRocks=new Uint8Array(E);wallSlice=[-1,-1];pilesAt=Array.from({length:E},()=>[]);tmp=new Float64Array(E);tmp2=new Float64Array(E+1);splash(e,t,o){this.splashes.length<600&&this.splashes.push(e,t,o)}omega(){return 2*Math.PI/this.swell.periodS}L0(){return zt*this.swell.periodS**2/(2*Math.PI)}setEnvelope(e){if(!this.swell.sets)return 1;const o=e%9;return o<5?.75+.3*Math.sin(Math.PI*(o+.5)/5):.5}blank(e){const t=()=>new Float64Array(E);return{id:e,alive:!0,xc:t(),A:t(),H:t(),st:t(),q:t(),hol:t(),foam:t(),c:t(),Lloc:t(),dead:new Uint8Array(E),onsetT:t().fill(NaN),onsetX:t().fill(NaN),onsetD:t().fill(NaN),onsetH:t().fill(NaN),onsetXi:t().fill(NaN),justLanded:new Uint8Array(E),summarized:!1,reflected:!1,boost:t(),echo:[null,null]}}spawn(){if(this.waves.filter(f=>f.alive&&!f.reflected).length>=vn)return;const e=this.waveCount++,t=1+.12*(this.rng.next()-.5),o=this.swell.heights,s=o?.length?o[Math.min(e,o.length-1)]:this.swell.heightM*this.setEnvelope(e)*t,r=this.swell.directionDeg*Math.PI/180,a=Math.tan(r),i=this.omega(),c=this.blank(e),l=-30-Math.abs(a)*C*.5;for(let f=0;f<E;f++){c.xc[f]=l+(V(f)-C/2)*a;const h=-this.table.bed(f,c.xc[f]),d=_t(i,h),b=d*h,p=i/d*.5*(1+2*b/Math.sinh(Math.min(2*b,40)));c.A[f]=s*s*p*Math.cos(r),c.H[f]=s}this.waves.push(c)}step(e){this.t+=e,this.t>=this.nextSpawn&&(this.spawn(),this.nextSpawn+=this.swell.periodS);const t=this.omega(),o=this.L0();for(const s of this.waves)s.alive&&this.stepWave(s,e,t,o);if(this.bathy.structure?.reflect){for(const s of[...this.waves])s.alive&&!s.reflected&&this.reflect(s,e,t,o);this.addBoost(e)}for(const s of this.waves){if(!s.alive)continue;let r=!1;for(let a=0;a<E;a++)s.dead[a]||(r=!0);if(r||(s.alive=!1),!s.summarized){let a=!1,i=0;for(let c=0;c<E;c++)this.onRocks[c]||(Number.isNaN(s.onsetT[c])?!s.dead[c]&&s.xc[c]<_&&(a=!0):i++);(!a||!s.alive)&&(s.summarized=!0,i>0&&this.summaries.push(this.summarize(s)),this.summaries.length>30&&this.summaries.shift())}}for(let s=this.waves.length-1;s>=0;s--)this.waves[s].alive||this.waves.splice(s,1)}reflect(e,t,o,s){const r=this.bathy.structure,{a,b:i,tan:c}=r.reflect;for(const l of[0,1]){const f=l?1:-1,h=this.wallSlice[l];if(h<1||h>E-2||e.dead[h])continue;const d=e.xc[h];if(d<r.tipX||d>r.endX)continue;const b=(e.xc[h+3*f]-e.xc[h])/(3*B);if(!(b>.02)||e.dead[h+3*f])continue;const p=Math.sqrt(1+b*b);let u=e.echo[l];if(!u){u=e.echo[l]=this.blank(e.id),u.reflected=!0,u.summarized=!0;for(let P=0;P<E;P++){const T=(P-h)*f;T<0?u.dead[P]=1:u.xc[P]=d-b*T*B}this.waves.push(u)}if(u.dead[h])continue;const g=e.H[h],k=this.groupSpeed(o,-this.table.bed(h,d)),M=e.st[h]>=1,v=M?g*g*k/p:e.A[h],m=e.c[h]*b/p*v,y=c/Math.sqrt(Math.max(g,.1)/s),A=a*y*y/(y*y+i)*(M?.6:1),w=t/B;M||(e.A[h]=Math.max(0,v-w*m)),u.st[h]<1&&(u.A[h]+=w*A*A*m),u.xc[h]=d,Math.floor(this.t/.12)!==Math.floor((this.t-t)/.12)&&g>.5&&this.splash(d,V(h-f),g*Math.min(.7,.25+b))}}addBoost(e){for(const t of this.waves)if(!(!t.alive||t.reflected)){t.boost.fill(0);for(const o of this.waves)if(!(!o.alive||!o.reflected))for(let s=0;s<E;s++){if(t.dead[s]||o.dead[s]||o.H[s]<.02)continue;const r=Ht(t.xc[s]-o.xc[s],o.Lloc[s]);r<.01||(t.boost[s]+=o.H[s]*r,t.st[s]>=1.5&&(o.A[s]*=1-Math.min(1,1.2*r*e),o.st[s]>=1&&(o.H[s]*=1-Math.min(1,.6*r*e))))}}}groupSpeed(e,t){const o=_t(e,t),s=o*Math.max(t,.02);return e/o*.5*(1+2*s/Math.sinh(Math.min(2*s,40)))}stepWave(e,t,o,s){const{xc:r,A:a,H:i,st:c,hol:l,foam:f,c:h,dead:d}=e,b=this.swell.periodS,p=this.tmp;xn(e,p);const u=this.bathy.structure;for(let m=0;m<E;m++){if(e.justLanded[m]=0,d[m])continue;const y=r[m],A=-this.table.bed(m,y);if(A<.05||y>_+5){this.onRocks[m]&&i[m]>.3&&this.splash(y,V(m),i[m]),d[m]=1,i[m]=0;continue}const w=_t(o,A),R=w*A,P=o/w,T=P*.5*(1+2*R/Math.sinh(Math.min(2*R,40))),L=Math.sqrt(1+p[m]*p[m]);e.Lloc[m]=P*b;const D=Math.max(2,.25*P*b),G=Math.max(0,(-this.table.bed(m,y-D)-A)/D),I=yn(G);if(c[m]<1){i[m]=Math.sqrt(Math.max(0,a[m])/(T/L));const z=G/Math.sqrt(Math.max(i[m],.05)/s);l[m]=Tt(.3,1.1,z),e.reflected&&(l[m]=0);const At=i[m]+e.boost[m],gt=At/(I*A);e.q[m]=Tt(.5,1,gt);const xe=Math.max(m>0?c[m-1]:0,m<E-1?c[m+1]:0);i[m]>.12&&(gt>=1||xe>=1.15&&gt>=.93)&&(c[m]=1,e.onsetT[m]=this.t,e.onsetX[m]=y,e.onsetD[m]=A,e.onsetH[m]=At,e.onsetXi[m]=z,e.reflected||this.onsets.push(y,V(m),l[m]))}else if(c[m]<2.6){const z=l[m],At=(1+1.5*z)*2*Math.sqrt(Math.max(i[m],.2)/zt),gt=c[m];c[m]+=t/At,gt<2&&c[m]>=2&&(e.justLanded[m]=1),c[m]>2&&(i[m]+=(Math.min(i[m],.6*A)-i[m])*Math.min(1,t/.9)),f[m]=Math.max(f[m],z<.5?Tt(1,1.5,c[m]):Tt(1.85,2.15,c[m]))}else{const z=.55*A;i[m]>z&&(i[m]+=(z-i[m])*Math.min(1,t/1.2)),i[m]*=1-.015*t,i[m]<.32*A?(f[m]-=t/3.5,f[m]<=.15&&(f[m]=0,c[m]=0,a[m]=i[m]*i[m]*(T/L),e.q[m]=0)):f[m]=Math.min(1,f[m]+t),i[m]<.06&&(d[m]=1,i[m]=0)}const bt=Math.sqrt(zt*(A+.5*i[m]));if(h[m]=Math.min(Math.max(P,bt),P*1.35+.5),r[m]+=h[m]*L*t,u?.kind==="pier"){if(i[m]>.5)for(const z of this.pilesAt[m])y<z&&r[m]>=z&&this.splash(z,V(m),i[m]*.45);Math.abs(V(m)-u.z)<5&&y>u.tipX&&(a[m]*=1-.0015*h[m]*t)}}const g=this.tmp2,k=m=>{const y=p[m];return-h[m]*y/Math.sqrt(1+y*y)},M=m=>d[m]===1||c[m]>=1;for(let m=0;m<=E;m++){const y=m-1,A=m;if(y<0||A>=E){const R=y<0?A:y;g[m]=M(R)?0:k(R)*a[R];continue}if(M(y)||M(A)||this.wallSlice[0]>=0&&this.onRocks[y]!==this.onRocks[A]&&u.tipX<Math.max(r[y],r[A])){g[m]=0;continue}const w=.5*(k(y)+k(A));g[m]=w*(w>0?a[y]:a[A])}const v=t/B;for(let m=0;m<E;m++)M(m)||(a[m]=Math.max(0,a[m]-v*(g[m+1]-g[m])));if(u?.kind==="jetty"){g.fill(0);for(let m=1;m<E;m++){if(M(m-1)||M(m)||Math.max(r[m-1],r[m])<u.tipX)continue;const y=.05*h[m]*e.Lloc[m];g[m]=Math.min(.24,y*t/(B*B))*(a[m]-a[m-1])}for(let m=0;m<E;m++)M(m)||(a[m]=Math.max(0,a[m]+g[m+1]-g[m]))}for(let m=1;m<E-1;m++){const y=d[m-1]?r[m]:r[m-1],A=d[m+1]?r[m]:r[m+1];p[m]=y+A-2*r[m]}for(let m=1;m<E-1;m++)d[m]||(r[m]+=.08*p[m])}liveSummary(){for(let e=this.waves.length-1;e>=0;e--){const t=this.waves[e];if(!(!t.alive||t.reflected)){for(let o=0;o<E;o++)if(!Number.isNaN(t.onsetT[o])&&!this.onRocks[o])return this.summarize(t)}}return null}activeCurl(){const e=this.bathy.structure,t=e?.reflect?.a===1?e:null;for(let o=this.waves.length-1;o>=0;o--){const s=this.waves[o];if(!s.alive||s.reflected)continue;let r=1/0,a=-1;for(let p=0;p<E;p++){const u=s.onsetT[p];!Number.isNaN(u)&&u<r&&!this.onRocks[p]&&(r=u,a=p)}if(a<0)continue;this.bathy.structure?.reflect&&(a=this.highestOnset(s));let i=-1,c=-1/0;for(let p=0;p<E;p++){const u=s.st[p];if(s.dead[p]||this.onRocks[p]||u<1.3||u>2||t&&(V(p)<t.z||V(p)>t.z+50))continue;const k=Math.abs(p-a)*(this.bathy.structure?.reflect?-1:1)+(s.H[p]+s.boost[p])*2+(p>a?.5:0);k>c&&(c=k,i=p)}if(i<0)continue;let l=i,f=i;for(;l>0&&i-l<3&&!s.dead[l-1]&&!this.onRocks[l-1];)l--;for(;f<E-1&&f-i<3&&!s.dead[f+1]&&!this.onRocks[f+1];)f++;const h=(s.xc[f]-s.xc[l])/(Math.max(1,f-l)*B),d=this.bathy.structure,b=d?.reflect?V(i)>d.z?1:-1:i>=a?1:-1;return{x:s.xc[i],z:V(i),H:s.H[i]+s.boost[i],dir:b,slope:h}}return null}highestOnset(e){let t=0,o=-1;for(let s=0;s<E;s++)!this.onRocks[s]&&e.onsetH[s]>o&&(o=e.onsetH[s],t=s);return t}summarize(e){let t=0,o=0,s=0,r=0,a=0,i=0,c=1/0,l=0;for(let v=0;v<E;v++)Number.isNaN(e.onsetT[v])||this.onRocks[v]||(t++,o+=e.onsetX[v],s+=e.onsetD[v],r=Math.max(r,e.onsetH[v]),a+=e.onsetXi[v],i+=e.hol[v],e.onsetT[v]<c&&(c=e.onsetT[v],l=v));const f=!!this.bathy.structure?.reflect;f&&(l=this.highestOnset(e));const h=3,d=[],b=[];for(let v=h;v<E-h;v++){const m=e.onsetT[v-h],y=e.onsetT[v+h];if(Number.isNaN(m)||Number.isNaN(y)||Number.isNaN(e.onsetT[v])||f&&Math.abs(v-l)>24||this.onRocks[v-h]||this.onRocks[v]||this.onRocks[v+h])continue;const A=y-m,w=Math.abs(A)<1e-9?1/0:2*h*B/Math.abs(A),R=Math.max(.5,e.c[v]),P=Number.isFinite(w)?Math.atan(R/w)*180/Math.PI:0;(A>=0?b:d).push([w,P])}const p=(v,m)=>{if(v.length<4)return NaN;const y=v.map(A=>A[m]).sort((A,w)=>A-w);return y[y.length>>1]},u=p(d,0),g=p(d,1),k=p(b,0),M=p(b,1);return{id:e.id,breakX:o/t,breakDepth:s/t,breakHeight:r,xi:a/t,hollow:i/t,peelLeft:u,peelRight:k,angleLeft:g,angleRight:M,brokenFraction:t/E,peakSlice:l,peakX:e.onsetX[l]}}}function to(n){return n<.25?"spilling":n<.6?"plunging (soft)":n<.9?"plunging":"plunging — hollow barrel"}function eo(n){return Number.isNaN(n)?"—":n<15?"closeout":n<30?"fast / racy":n<50?"makeable, fast":n<70?"ideal peel":"slow, mushy shoulder"}const X=1.6,Zt=[[0,1],[.1,.976],[.2,.905],[.3,.794],[.4,.655],[.5,.5],[.6,.345],[.7,.206],[.8,.095],[.9,.024],[1,0],[1.18,0],[1.38,0],[X,0]],wn=[[0,1],[.14,.99],[.26,.94],[.34,.84],[.38,.71],[.4,.57],[.42,.44],[.46,.31],[.52,.2],[.61,.11],[.73,.05],[.9,.015],[1.15,0],[X,0]],kn=[[0,1],[.2,1.03],[.38,1],[.52,.88],[.57,.73],[.5,.7],[.4,.66],[.33,.54],[.31,.39],[.34,.25],[.42,.13],[.58,.05],[.9,.01],[X,0]],An=[[0,1],[.3,1.04],[.62,.97],[.88,.76],[1,.44],[.9,.46],[.76,.69],[.52,.8],[.28,.72],[.12,.54],[.09,.31],[.18,.12],[.42,.03],[X,0]],Mn=[[0,1],[.34,1.02],[.72,.92],[1.02,.64],[1.16,.16],[1.06,.22],[.92,.52],[.64,.68],[.36,.63],[.16,.47],[.1,.27],[.2,.1],[.46,.03],[X,0]],Gt=[[0,1],[.16,.97],[.3,.88],[.42,.72],[.5,.54],[.52,.42],[.5,.36],[.53,.3],[.58,.22],[.66,.14],[.77,.07],[.92,.03],[1.15,.005],[X,0]],Pn=[[0,1],[.14,.99],[.27,.93],[.37,.83],[.44,.71],[.5,.58],[.56,.46],[.63,.34],[.71,.23],[.8,.13],[.9,.06],[1.02,.02],[1.2,0],[X,0]],En=[[0,1],[.13,1],[.24,.96],[.32,.88],[.36,.8],[.34,.75],[.37,.67],[.44,.56],[.52,.44],[.62,.31],[.74,.18],[.88,.08],[1.08,.02],[X,0]],Rn=[[0,1],[.14,.99],[.27,.93],[.37,.83],[.42,.72],[.41,.64],[.44,.55],[.5,.45],[.58,.34],[.67,.23],[.78,.13],[.9,.06],[1.1,.01],[X,0]],st=Zt.length,ve={stages:[0,1,1.35,1.7,2,2.6],keys:[Zt,wn,kn,An,Mn,Gt]},ye={stages:[0,1,1.35,1.7,2,2.6],keys:[Zt,Pn,En,Rn,Gt,Gt]};for(const n of[ve,ye])for(const e of n.keys)if(e.length!==st)throw new Error("profile key length mismatch");function Tn(n){const e=n<0?0:n>1?1:n;return e*e*(3-2*e)}function ae(n,e,t){const{stages:o,keys:s}=n;let r=0;for(;r<o.length-2&&e>o[r+1];)r++;const a=o[r+1]-o[r],i=Tn((e-o[r])/a),c=s[r],l=s[r+1];for(let f=0;f<st;f++)t[2*f]=c[f][0]+(l[f][0]-c[f][0])*i,t[2*f+1]=c[f][1]+(l[f][1]-c[f][1])*i}const re=new Float64Array(2*st),Bt=new Float64Array(2*st);function Ln(n,e,t){ae(ve,n,re),ae(ye,n,Bt);const o=e<0?0:e>1?1:e;for(let s=0;s<2*st;s++)t[s]=Bt[s]+(re[s]-Bt[s])*o;return t}function Sn(n,e,t){const o=st;let s=Math.floor(e);s<0&&(s=0),s>o-2&&(s=o-2);const r=e-s,a=s>0?s-1:0,i=s+2<o?s+2:o-1,c=r*r,l=c*r;for(let f=0;f<2;f++){const h=n[2*a+f],d=n[2*s+f],b=n[2*(s+1)+f],p=n[2*i+f];t[f]=.5*(2*d+(-h+b)*r+(2*h-5*d+4*b-p)*c+(-h+3*d-3*b+p)*l)}}function Nn(n){return n<=.5||n>=7?0:n<1.5?n-.5:n>6?7-n:1}function Fn(n,e){const t=.5*(1+Math.cos(Math.PI*n));return Math.pow(t,e)}const O=-10,U=.34,S=Math.ceil((_+10-O)/U)+1,N=9;function Y(n,e,t){const o=Math.min(1,Math.max(0,(t-n)/(e-n)));return o*o*(3-2*o)}class ut{static DX=1;nx=Math.ceil(_/ut.DX)+1;v=new Float32Array(this.nx*E);decay(e){const t=Math.exp(-e/9);for(let o=0;o<this.v.length;o++)this.v[o]*=t}deposit(e,t,o,s){const r=Math.max(0,Math.floor(t/ut.DX)),a=Math.min(this.nx-1,Math.ceil(o/ut.DX)),i=e*this.nx;for(let c=r;c<=a;c++){const l=Math.sin(c*12.9898+e*78.233)*43758.5453,f=.55+.45*(l-Math.floor(l)),h=s*f;this.v[i+c]<h&&(this.v[i+c]=h)}}sample(e,t){const o=t/ut.DX,s=Math.floor(o);if(s<0||s>=this.nx-1)return 0;const r=o-s,a=e*this.nx;return this.v[a+s]*(1-r)+this.v[a+s+1]*r}}class no{data=new Float32Array(E*S*N);foam=new ut;ctrl=new Float64Array(2*st);res=[0,0];geoms=[];rngState=1234567;rand(){return this.rngState=this.rngState*1664525+1013904223>>>0,this.rngState/4294967296}geom(e,t){if(e.dead[t]||e.reflected)return null;const o=e.H[t]+e.boost[t]*(e.st[t]<2?1:Math.max(.35,1-1.1*(e.st[t]-2)));if(o<.02)return null;const s=e.st[t],r=e.hol[t],a=Math.max(8,e.Lloc[t]),i=Math.min(.42*a,70),c=o*(2.3-1.05*r),l=o*1.9;let f,h;if(s<1){const u=e.q[t];h=.97*u;const g=.25*a;f=g+(c-g)*Math.pow(u,1.6)}else if(s<2)h=s,f=c*(1+.18*r*(s-1));else{h=s;const u=Y(2,2.6,s);f=c*(1+.18*r)*(1-u)+l*u}const d=X*f,b=Math.max(d,Math.min(4+4.5*o,.3*a)),p=Math.min(12,.2*a);return{xc:e.xc[t],H:o,Lb:i,Lf:f,Ws:b,B:p,stage:h,hol:r,foam:e.foam[t],wave:e}}build(e,t,o){const s=this.data,r=this.foam;r.decay(t);const a=this.res,i=this.ctrl;for(let l=0;l<E;l++){const f=V(l),h=l*S*N;for(let u=0;u<S;u++){const g=h+u*N;s[g]=O+u*U,s[g+1]=0,s[g+2]=f,s[g+6]=0,s[g+7]=0}const d=this.geoms;d.length=0;for(const u of e.waves){if(!u.alive)continue;const g=this.geom(u,l);g&&d.push(g)}for(const u of d){const g=1+.9*Math.min(1,u.stage),k=Math.max(0,Math.floor((u.xc-u.Lb-O)/U)),M=Math.min(S-1,Math.ceil((u.xc-O)/U)),v=u.stage>=1.9?u.foam:0;for(let m=k;m<=M;m++){const y=O+m*U-u.xc;if(y<-u.Lb||y>0)continue;const A=u.H*Fn(y/u.Lb,g),w=h+m*N;A>s[w+1]&&(s[w+1]=A);const R=v*Y(-.45*u.Lb,-.02*u.Lb,y);R>s[w+6]&&(s[w+6]=R)}}for(const u of d){Ln(u.stage,u.hol,i);const g=Math.max(0,Math.ceil((u.xc-O)/U)),k=Math.min(S-1,Math.floor((u.xc+u.Ws+u.B-O)/U)),M=X*u.Lf,v=u.stage,m=u.hol*Y(1.05,1.35,v)*(1-Y(2.05,2.5,v)),y=(1-u.hol)*Y(1,1.4,v),A=Y(1.9,2.15,v),w=u.hol*Y(1.55,2,v);for(let R=g;R<=k;R++){const P=O+R*U-u.xc,T=h+R*N;if(P<=u.Ws){const L=P/u.Ws*(st-1);Sn(i,L,a),s[T]=u.xc+u.Lf*a[0],s[T+1]=u.H*a[1];const D=Nn(L),G=L>6.5&&L<12?Math.min(1,(L-6.5)*1.5)*Math.min(1,(12-L)*.8):0;s[T+7]=D>0?m*D:-m*G;let I=0;L<7&&(I=Math.max(I,y*(1-L/7))),I=Math.max(I,w*D*Y(2,4.5,L)*.9),I=Math.max(I,A*u.foam*(L<11?1:(13-L)/2)),v<1&&u.wave.q[l]>.85&&(I=Math.max(I,.25*(u.wave.q[l]-.85)/.15*(L<3?1:0))),I>s[T+6]&&(s[T+6]=I)}else{const L=Y(u.Ws,u.Ws+u.B,P),D=u.xc+M,G=u.xc+u.Ws,I=(D-G)*(1-L);s[T]=O+R*U+I}}if(v>=1.95&&u.foam>.1?r.deposit(l,u.xc-4,u.xc+M*.8,u.foam*.85):v>=1.2&&u.hol<.5&&r.deposit(l,u.xc-1,u.xc+M*.5,.6*y),o){const R=u.wave.c[l];if(u.wave.justLanded[l]&&u.hol>.4){const P=u.xc+u.Lf*1.1,T=Math.round(10+14*u.H*u.hol);for(let L=0;L<T;L++)o.emit(P+(this.rand()-.5)*1.2,.2*u.H,f+(this.rand()-.5)*B,R*(.5+.6*this.rand()),(2.5+4.5*this.rand())*Math.sqrt(u.H),(this.rand()-.5)*2,1)}v>1.7&&v<2&&u.hol>.5&&this.rand()<.35&&o.emit(u.xc+u.Lf*.9,u.H*.75,f+(this.rand()-.5)*B,R*.9,1+this.rand()*1.5,0,1),v>=2&&u.foam>.4&&this.rand()<.5*u.foam*t*30&&o.emit(u.xc+u.Lf*.45,u.H*.55,f+(this.rand()-.5)*B,R*.8,.8+1.5*this.rand()*Math.sqrt(u.H),this.rand()-.5,1)}}for(const u of e.waves){if(!u.alive||!u.reflected||u.dead[l]||u.H[l]<.02)continue;let g=1;for(const m of d)g=Math.min(g,1-Ht(m.xc-u.xc[l],u.Lloc[l]));const k=u.st[l]>=1.2?u.foam[l]:0,M=Math.max(0,Math.floor((u.xc[l]-32-O)/U)),v=Math.min(S-1,Math.ceil((u.xc[l]+32-O)/U));for(let m=M;m<=v;m++){const y=h+m*N,A=Ht(s[y]-u.xc[l],u.Lloc[l])*g;s[y+1]+=u.H[l]*A;const w=k*Y(.5,.9,A);w>s[y+6]&&(s[y+6]=w)}k>.2&&r.deposit(l,u.xc[l]-2,u.xc[l]+1,.6*k)}const b=Math.min(1,f/14,(C-f)/14);if(b<1){const u=b*b*(3-2*b);for(let g=0;g<S;g++){const k=h+g*N;s[k+1]*=u,s[k]=O+g*U+(s[k]-(O+g*U))*u,s[k+7]*=u}}const p=e.t;for(let u=0;u<S;u++){const g=h+u*N,k=s[g+6];if(k>.2&&s[g+1]>.05){const M=s[g],v=Math.sin(M*1.31+p*3.1+f*.37)*Math.sin(f*1.73-p*2.3+M*.21)+.5*Math.sin(M*2.9-p*4.7)*Math.sin(f*3.1+p*3.9);s[g+1]+=(k-.2)*.22*(.6+v)*Math.min(1,s[g+1])}}for(let u=0;u<S;u++){const g=h+u*N,k=r.sample(l,s[g]);k>s[g+6]&&(s[g+6]=k),s[g+8]=s[g+1]-e.table.bed(l,s[g])}}const c=e.splashes;if(o)for(let l=0;l<c.length;l+=3){const f=c[l+2],h=Math.round(6+22*f);for(let d=0;d<h;d++)o.emit(c[l]+(this.rand()-.7)*2*f,.3*f,c[l+1]+(this.rand()-.5)*2.5,(this.rand()-.75)*3,(3+5.5*this.rand())*Math.sqrt(f),(this.rand()-.5)*3,1)}c.length=0,this.computeNormals()}computeNormals(){const e=this.data;for(let t=0;t<E;t++){const o=t>0?t-1:t,s=t<E-1?t+1:t;for(let r=0;r<S;r++){const a=r>0?r-1:r,i=r<S-1?r+1:r,c=(t*S+a)*N,l=(t*S+i)*N,f=(o*S+r)*N,h=(s*S+r)*N,d=e[l]-e[c],b=e[l+1]-e[c+1],p=e[l+2]-e[c+2],u=e[h]-e[f],g=e[h+1]-e[f+1],k=e[h+2]-e[f+2];let M=g*p-k*b,v=k*d-u*p,m=u*b-g*d;const y=1/(Math.sqrt(M*M+v*v+m*m)||1);M*=y,v*=y,m*=y;const A=(t*S+r)*N;e[A+3]=M,e[A+4]=v,e[A+5]=m}}}slicePolyline(e,t){t.length=0;const o=this.data;for(let s=0;s<S;s++){const r=(e*S+s)*N;t.push(o[r],o[r+1])}return t}}function zn(n,e,t,o){const s=1/Math.tan(n/2),r=new Float32Array(16);return r[0]=s/e,r[5]=s,r[10]=(o+t)/(t-o),r[11]=-1,r[14]=2*o*t/(t-o),r}function Vn(n,e,t){const o=n[0]-e[0],s=n[1]-e[1],r=n[2]-e[2];let a=Math.hypot(o,s,r)||1;const i=[o/a,s/a,r/a];let c=[t[1]*i[2]-t[2]*i[1],t[2]*i[0]-t[0]*i[2],t[0]*i[1]-t[1]*i[0]];a=Math.hypot(c[0],c[1],c[2])||1,c=[c[0]/a,c[1]/a,c[2]/a];const l=[i[1]*c[2]-i[2]*c[1],i[2]*c[0]-i[0]*c[2],i[0]*c[1]-i[1]*c[0]],f=new Float32Array(16);return f[0]=c[0],f[4]=c[1],f[8]=c[2],f[1]=l[0],f[5]=l[1],f[9]=l[2],f[2]=i[0],f[6]=i[1],f[10]=i[2],f[12]=-(c[0]*n[0]+c[1]*n[1]+c[2]*n[2]),f[13]=-(l[0]*n[0]+l[1]*n[1]+l[2]*n[2]),f[14]=-(i[0]*n[0]+i[1]*n[1]+i[2]*n[2]),f[15]=1,f}function $n(n,e){const t=new Float32Array(16);for(let o=0;o<4;o++)for(let s=0;s<4;s++){let r=0;for(let a=0;a<4;a++)r+=n[a*4+s]*e[o*4+a];t[o*4+s]=r}return t}const $t=`
uniform vec3 uSun;
uniform vec3 uCam;
uniform float uTime;
uniform float uCut;
vec3 skyCol(vec3 d) {
  float h = clamp(d.y, -0.2, 1.0);
  vec3 zen = vec3(0.08, 0.26, 0.62);
  vec3 hor = vec3(0.55, 0.73, 0.90);
  vec3 c = mix(hor, zen, pow(max(h, 0.0), 0.55));
  if (h < 0.0) c = mix(hor, vec3(0.18, 0.35, 0.45), min(1.0, -h * 5.0));
  float s = max(dot(d, uSun), 0.0);
  c += vec3(1.0, 0.85, 0.6) * (pow(s, 8.0) * 0.35 + pow(s, 900.0) * 18.0);
  return c;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
vec3 tonemap(vec3 c) {
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
`,In=`#version 300 es
in vec2 aPos; out vec2 vNdc;
void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.9999, 1.0); }`,Dn=`#version 300 es
precision highp float;
${$t}
uniform mat4 uInvVP;
in vec2 vNdc; out vec4 o;
void main() {
  vec4 p = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(p.xyz / p.w - uCam);
  o = vec4(tonemap(skyCol(d)), 1.0);
}`,Cn=`#version 300 es
in vec3 aPos; in vec3 aNrm; in float aRock;
uniform mat4 uVP;
out vec3 vP; out vec3 vN; out float vRock;
void main() { vP = aPos; vN = aNrm; vRock = aRock; gl_Position = uVP * vec4(aPos, 1.0); }`,_n=`#version 300 es
precision highp float;
${$t}
uniform sampler2D uBreak;
uniform float uContours;
uniform float uBreakOn;
uniform float uDepthColor;
uniform vec2 uDomain;
in vec3 vP; in vec3 vN; in float vRock; out vec4 o;
void main() {
  if (vP.z > uCut) discard;
  vec3 N = normalize(vN);
  float depth = -vP.y;
  float n = fbm(vP.xz * 0.6);
  vec3 sand = mix(vec3(0.80, 0.70, 0.50), vec3(0.88, 0.80, 0.62), n);
  vec3 rock = mix(vec3(0.30, 0.30, 0.26), vec3(0.45, 0.42, 0.33), fbm(vP.xz * 1.3));
  rock = mix(rock, vec3(0.25, 0.36, 0.25), smoothstep(0.55, 0.8, fbm(vP.xz * 0.4 + 3.0)) * 0.6);
  vec3 alb = mix(sand, rock, clamp(vRock, 0.0, 1.0));
  // aRock > 1.5 marks built parts: 2 = timber, 3 = armour stone.
  bool built = vRock > 1.5;
  if (built) {
    float grain = noise(vec2((vP.x + vP.y) * 6.0, vP.z * 2.0));
    vec3 timber = mix(vec3(0.36, 0.26, 0.17), vec3(0.52, 0.40, 0.27), grain);
    vec3 stone = mix(vec3(0.36, 0.35, 0.33), vec3(0.58, 0.56, 0.52), fbm(vP.xz * 1.7 + vP.y));
    alb = vRock > 2.5 ? stone : timber;
    // Weed and wet band around the waterline.
    alb = mix(alb, vec3(0.13, 0.17, 0.10), 0.75 * (1.0 - smoothstep(0.2, 1.4, vP.y)));
  }
  float dif = max(dot(N, uSun), 0.0) * 0.8 + 0.3;
  vec3 c = alb * dif;
  if (depth > 0.0) {
    // Caustics (two scrolling cell patterns), fading with depth.
    vec2 q = vP.xz * 0.45;
    float ca = pow(abs(sin(fbm(q + uTime * 0.35) * 6.3) * sin(fbm(q * 1.3 - uTime * 0.27) * 6.3)), 3.0);
    c += vec3(0.9, 1.0, 0.95) * ca * 0.3 * exp(-depth * 0.3);
    c *= mix(vec3(0.85, 0.95, 0.95), vec3(0.25, 0.5, 0.6), clamp(depth * 0.15, 0.0, 1.0));
  } else {
    c *= 1.08; // dry sand
  }
  if (uDepthColor > 0.5 && depth > 0.0 && !built) {
    // Depth colour map: red (awash) -> yellow -> green -> blue (deep).
    vec3 pal;
    if (depth < 1.0) pal = mix(vec3(0.95, 0.25, 0.18), vec3(1.0, 0.55, 0.15), depth);
    else if (depth < 2.5) pal = mix(vec3(1.0, 0.55, 0.15), vec3(1.0, 0.9, 0.3), (depth - 1.0) / 1.5);
    else if (depth < 5.0) pal = mix(vec3(1.0, 0.9, 0.3), vec3(0.35, 0.82, 0.45), (depth - 2.5) / 2.5);
    else if (depth < 9.0) pal = mix(vec3(0.35, 0.82, 0.45), vec3(0.2, 0.6, 0.9), (depth - 5.0) / 4.0);
    else pal = mix(vec3(0.2, 0.6, 0.9), vec3(0.12, 0.25, 0.65), clamp((depth - 9.0) / 5.0, 0.0, 1.0));
    c = pal * (0.55 + 0.55 * max(dot(N, uSun), 0.0));
  }
  // Depth contours every 1 m (5 m bold), only under water.
  if (uContours > 0.5 && depth > 0.05 && !built) {
    float w = fwidth(depth);
    float f = abs(fract(depth + 0.5) - 0.5) / max(w, 1e-4);
    float line = 1.0 - smoothstep(0.5, 1.5, f);
    float f5 = abs(fract(depth / 5.0 + 0.5) - 0.5) * 5.0 / max(w, 1e-4);
    float line5 = 1.0 - smoothstep(0.8, 2.2, f5);
    c = mix(c, vec3(0.05, 0.25, 0.35), max(line * 0.35, line5 * 0.7));
  }
  // Break-zone map: where crests have started to break.
  vec2 uv = vec2(vP.x / uDomain.x, vP.z / uDomain.y);
  if (uBreakOn > 0.5 && !built && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
    vec4 b = texture(uBreak, uv);
    float a = clamp(b.r * 1.4, 0.0, 0.85);
    vec3 bc = mix(vec3(1.0, 0.85, 0.2), vec3(1.0, 0.2, 0.35), b.g);
    c = mix(c, bc, a);
  }
  float fog = 1.0 - exp(-length(vP - uCam) * 0.0009);
  c = mix(c, skyCol(normalize(vP - uCam)), fog * 0.6);
  o = vec4(tonemap(c), 1.0);
}`,Bn=`#version 300 es
in vec3 aPos; in vec3 aNrm; in vec3 aAttr;
uniform mat4 uVP;
out vec3 vP; out vec3 vN; out vec3 vA;
void main() { vP = aPos; vN = aNrm; vA = aAttr; gl_Position = uVP * vec4(aPos, 1.0); }`,On=`#version 300 es
precision highp float;
${$t}
uniform sampler2D uBreak;
uniform float uBreakOn;
uniform float uXray;
uniform vec2 uDomain;
in vec3 vP; in vec3 vN; in vec3 vA; out vec4 o;
void main() {
  if (vP.z > uCut) discard;
  float foam = clamp(vA.x, 0.0, 1.0);
  float lip = clamp(vA.y, 0.0, 1.0);
  float occ = clamp(-vA.y, 0.0, 1.0);
  float col = max(vA.z, 0.0);
  vec3 N = normalize(vN);
  bool inside = !gl_FrontFacing;
  if (inside) N = -N;
  vec3 V = normalize(uCam - vP);
  // Fine ripples (normal perturbation), damped where foam covers the water.
  vec2 q = vP.xz;
  float t = uTime;
  vec2 g = vec2(
    cos(q.x * 1.7 + t * 2.1) * 0.6 + cos(q.x * 0.9 + q.y * 1.3 - t * 1.6) * 0.5 + cos(q.x * 3.1 - q.y * 2.3 + t * 3.0) * 0.25,
    cos(q.y * 1.9 - t * 1.8) * 0.5 + cos(q.x * 0.9 + q.y * 1.3 - t * 1.6) * 0.6 + cos(q.x * 2.7 + q.y * 3.3 + t * 2.6) * 0.25);
  N = normalize(N + vec3(-g.x, 0.0, -g.y) * 0.06 * (1.0 - foam));
  // Streaks running up steep faces (water drawn up the wave).
  float steep = 1.0 - abs(N.y);
  if (steep > 0.05) {
    float sn = noise(vec2(vP.y * 1.2 - t * 0.8, vP.z * 2.2)) - 0.5;
    float sn2 = noise(vec2(vP.y * 3.0 - t * 1.7, vP.z * 6.0)) - 0.5;
    N = normalize(N + vec3(0.0, 0.0, (sn + sn2 * 0.5) * 0.35 * steep * (1.0 - foam)));
  }
  float nv = max(dot(N, V), 0.0);
  float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
  vec3 R = reflect(-V, N);
  if (R.y < 0.0) R.y = -R.y * 0.3;
  vec3 refl = skyCol(R) * 0.85;
  // Water body: deep blue in deep water, turquoise in the shallows.
  vec3 deep = vec3(0.01, 0.09, 0.18);
  vec3 shallow = vec3(0.02, 0.40, 0.45);
  vec3 body = mix(shallow, deep, 1.0 - exp(-col * 0.16));
  body *= 0.55 + 0.45 * max(dot(N, uSun), 0.0);
  // Light through the wave: lip + upper face glow when looking toward the sun.
  float back = pow(max(dot(-V, uSun), 0.0), 2.0) * 0.8 + 0.25;
  float thin = clamp(lip + smoothstep(0.6, 3.5, vP.y) * 0.4, 0.0, 1.0);
  vec3 sss = vec3(0.10, 0.85, 0.62) * thin * back * (inside ? 0.6 : 1.0);
  vec3 c = body + sss * 0.75;
  // Shadow inside the tube; darker trough at the base of the face.
  c *= 1.0 - 0.55 * occ;
  c *= 0.8 + 0.2 * smoothstep(-0.2, 1.2, vP.y);
  c = mix(c, refl, F);
  float spec = pow(max(dot(R, uSun), 0.0), 700.0) * 9.0 * (1.0 - foam);
  c += vec3(1.0, 0.92, 0.8) * spec;
  // Foam: broken-up white with bubbly holes, lit diffusely.
  float fn = fbm(q * 0.55 + vec2(-t * 0.25, 0.0)) * 0.65 + fbm(q * 2.3 + vec2(t * 0.6, t * 0.2)) * 0.35;
  float fm = smoothstep(1.0 - foam * 1.05, 1.15 - foam * 0.85, fn + foam * 0.35);
  fm = max(fm, smoothstep(0.85, 1.0, foam) * 0.9);
  vec3 fN = normalize(N + vec3(fbm(q * 1.7 + t * 0.4) - 0.5, 0.0, fbm(q * 1.7 + 4.0 - t * 0.3) - 0.5) * 1.4);
  float fl = 0.55 + 0.5 * max(dot(fN, uSun), 0.0);
  fl *= 0.8 + 0.25 * fbm(q * 4.0 + t);
  vec3 foamCol = vec3(0.93, 0.97, 1.0) * fl;
  c = mix(c, foamCol, fm);
  // Opacity: see the bottom through flat shallow water, wave faces opaque.
  float a = 0.18 + 0.82 * (1.0 - exp(-col * 0.13));
  a = clamp(a + smoothstep(0.15, 1.0, vP.y) * 0.9 + fm + F * 0.5 + lip, 0.0, 1.0);
  if (inside) a = 1.0;
  if (uXray > 0.5) {
    // See-through water: keep only foam, the lip and a hint of the wave body.
    a = clamp(0.06 + fm * 0.7 + lip * 0.25 + smoothstep(0.3, 2.5, vP.y) * 0.3, 0.0, 1.0);
  }
  float fog = 1.0 - exp(-length(vP - uCam) * 0.0009);
  c = mix(c, skyCol(normalize(vP - uCam)), fog * 0.6);
  vec3 outc = tonemap(c);
  if (uBreakOn > 0.5) {
    vec2 uv = vec2(vP.x / uDomain.x, vP.z / uDomain.y);
    if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
      vec4 b = texture(uBreak, uv);
      vec3 bc = mix(vec3(1.0, 0.85, 0.2), vec3(1.0, 0.2, 0.35), b.g);
      outc = mix(outc, bc, clamp(b.r * 1.2, 0.0, 0.7) * (1.0 - fm * 0.5));
      a = max(a, clamp(b.r * 1.2, 0.0, 0.7));
    }
  }
  o = vec4(outc * a, a);
}`,Un=`#version 300 es
in vec2 aXY; uniform mat4 uVP; uniform float uZ; out vec2 vXY;
void main() { vXY = aXY; gl_Position = uVP * vec4(aXY.x, aXY.y, uZ, 1.0); }`,Xn=`#version 300 es
precision highp float;
${$t}
uniform vec4 uColor; uniform float uMode;
in vec2 vXY; out vec4 o;
void main() {
  vec3 c;
  if (uMode < 0.5) {
    // Water cross-section: light from the surface, darker with depth.
    float d = max(-vXY.y, 0.0);
    c = mix(vec3(0.08, 0.55, 0.62), vec3(0.01, 0.12, 0.25), 1.0 - exp(-d * 0.25));
    c += vec3(0.05, 0.25, 0.2) * smoothstep(0.0, 3.0, vXY.y);
  } else {
    float n = fbm(vXY * 1.5);
    c = mix(vec3(0.62, 0.50, 0.33), vec3(0.75, 0.63, 0.44), n) * (0.75 + 0.25 * smoothstep(-12.0, 0.0, vXY.y));
  }
  o = vec4(tonemap(c * uColor.rgb), 1.0);
}`,Yn=`#version 300 es
in vec3 aPos; in vec4 aCol; uniform mat4 uVP; out vec4 vCol;
void main() { vCol = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`,jn=`#version 300 es
precision highp float;
in vec4 vCol; out vec4 o;
void main() { o = vec4(vCol.rgb * vCol.a, vCol.a); }`,Wn=`#version 300 es
in vec4 aP; uniform mat4 uVP; uniform float uScale; out float vA;
void main() {
  vec4 p = uVP * vec4(aP.xyz, 1.0);
  gl_Position = p;
  gl_PointSize = clamp(uScale * 0.35 / p.w, 1.5, 40.0);
  vA = aP.w;
}`,qn=`#version 300 es
precision highp float;
uniform float uCut; in float vA; out vec4 o;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d) * 4.0;
  if (r > 1.0) discard;
  float a = (1.0 - r) * vA * 0.75;
  o = vec4(vec3(0.95, 0.98, 1.0) * a, a);
}`;function ht(n,e,t){const o=(r,a)=>{const i=n.createShader(r);if(n.shaderSource(i,a),n.compileShader(i),!n.getShaderParameter(i,n.COMPILE_STATUS))throw new Error(n.getShaderInfoLog(i)??"shader");return i},s=n.createProgram();if(n.attachShader(s,o(n.VERTEX_SHADER,e)),n.attachShader(s,o(n.FRAGMENT_SHADER,t)),n.linkProgram(s),!n.getProgramParameter(s,n.LINK_STATUS))throw new Error(n.getProgramInfoLog(s)??"link");return s}class et{static MAX=6e3;p=new Float32Array(et.MAX*4);v=new Float32Array(et.MAX*3);life=new Float32Array(et.MAX);maxLife=new Float32Array(et.MAX);count=0;cursor=0;emit(e,t,o,s,r,a,i){for(let c=0;c<i;c++){const l=this.cursor;this.cursor=(this.cursor+1)%et.MAX,this.count<et.MAX&&this.count++,this.p[4*l]=e,this.p[4*l+1]=t,this.p[4*l+2]=o,this.p[4*l+3]=1,this.v[3*l]=s,this.v[3*l+1]=r,this.v[3*l+2]=a;const f=.8+Math.random()*1.2;this.life[l]=f,this.maxLife[l]=f}}step(e){const t=Math.exp(-e*1.2);for(let o=0;o<this.count;o++){if(this.life[o]<=0){this.p[4*o+3]=0;continue}this.life[o]-=e,this.v[3*o]*=t,this.v[3*o+2]*=t,this.v[3*o+1]=this.v[3*o+1]*t-9.81*e*.7,this.p[4*o]+=this.v[3*o]*e,this.p[4*o+1]+=this.v[3*o+1]*e,this.p[4*o+2]+=this.v[3*o+2]*e,this.p[4*o+1]<-.2&&(this.life[o]=0),this.p[4*o+3]=Math.max(0,this.life[o]/this.maxLife[o])}}}class oo{constructor(e){this.canvas=e;const t=e.getContext("webgl2",{antialias:!0,stencil:!0,premultipliedAlpha:!1});if(!t)throw new Error("WebGL2 not available");this.gl=t,this.skyProg=ht(t,In,Dn),this.bedProg=ht(t,Cn,_n),this.waterProg=ht(t,Bn,On),this.capProg=ht(t,Un,Xn),this.sprayProg=ht(t,Wn,qn),this.ovlProg=ht(t,Yn,jn),this.ovlVao=t.createVertexArray(),t.bindVertexArray(this.ovlVao),this.ovlVbo=t.createBuffer(),t.bindBuffer(t.ARRAY_BUFFER,this.ovlVbo);{const h=t.getAttribLocation(this.ovlProg,"aPos"),d=t.getAttribLocation(this.ovlProg,"aCol");t.enableVertexAttribArray(h),t.vertexAttribPointer(h,3,t.FLOAT,!1,28,0),t.enableVertexAttribArray(d),t.vertexAttribPointer(d,4,t.FLOAT,!1,28,12)}t.bindVertexArray(null),this.skyVao=t.createVertexArray(),t.bindVertexArray(this.skyVao);const o=t.createBuffer();t.bindBuffer(t.ARRAY_BUFFER,o),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),t.STATIC_DRAW);const s=t.getAttribLocation(this.skyProg,"aPos");t.enableVertexAttribArray(s),t.vertexAttribPointer(s,2,t.FLOAT,!1,0,0),this.waterVao=t.createVertexArray(),t.bindVertexArray(this.waterVao),this.waterVbo=t.createBuffer(),t.bindBuffer(t.ARRAY_BUFFER,this.waterVbo),t.bufferData(t.ARRAY_BUFFER,E*S*N*4,t.DYNAMIC_DRAW),this.bindWaterAttribs();const r=new Uint32Array((E-1)*(S-1)*6);let a=0;for(let h=0;h<E-1;h++)for(let d=0;d<S-1;d++){const b=h*S+d,p=b+1,u=b+S,g=u+1;r[a++]=b,r[a++]=u,r[a++]=p,r[a++]=p,r[a++]=u,r[a++]=g}const i=t.createBuffer();t.bindBuffer(t.ELEMENT_ARRAY_BUFFER,i),t.bufferData(t.ELEMENT_ARRAY_BUFFER,r,t.STATIC_DRAW),this.waterCount=r.length,this.oceanVao=t.createVertexArray(),t.bindVertexArray(this.oceanVao);const c=t.createBuffer();t.bindBuffer(t.ARRAY_BUFFER,c),this.oceanVbo=c,t.bufferData(t.ARRAY_BUFFER,N*4,t.STATIC_DRAW),this.bindWaterAttribs(),this.oceanCount=0,this.capVao=t.createVertexArray(),t.bindVertexArray(this.capVao),this.capVbo=t.createBuffer(),t.bindBuffer(t.ARRAY_BUFFER,this.capVbo),t.bufferData(t.ARRAY_BUFFER,(S+8)*3*2*4*2,t.DYNAMIC_DRAW);const l=t.getAttribLocation(this.capProg,"aXY");t.enableVertexAttribArray(l),t.vertexAttribPointer(l,2,t.FLOAT,!1,0,0),this.sprayVao=t.createVertexArray(),t.bindVertexArray(this.sprayVao),this.sprayVbo=t.createBuffer(),t.bindBuffer(t.ARRAY_BUFFER,this.sprayVbo),t.bufferData(t.ARRAY_BUFFER,et.MAX*16,t.DYNAMIC_DRAW);const f=t.getAttribLocation(this.sprayProg,"aP");t.enableVertexAttribArray(f),t.vertexAttribPointer(f,4,t.FLOAT,!1,0,0),t.bindVertexArray(null),this.breakTex=t.createTexture(),t.bindTexture(t.TEXTURE_2D,this.breakTex),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE)}gl;skyProg;bedProg;waterProg;capProg;sprayProg;ovlProg;ovlVao;ovlVbo;ovlCount=0;depthColor=!1;xray=!1;yScale=1;lastInvVP=null;skyVao;bedVao=null;bedCount=0;waterVao;waterVbo;waterCount=0;oceanVao;oceanCount=0;oceanVbo=null;breakOnWater=!1;showBreak=!0;capVao;capVbo;sprayVao;sprayVbo;breakTex;breakMap=new Float32Array(260*128*2);breakBytes=new Uint8Array(260*128*4);breakDirty=!0;sun=ie([-.55,.5,.25]);contours=!0;bathy=null;bindWaterAttribs(){const e=this.gl,t=this.waterProg,o=4,s=e.getAttribLocation(t,"aPos"),r=e.getAttribLocation(t,"aNrm"),a=e.getAttribLocation(t,"aAttr");e.enableVertexAttribArray(s),e.vertexAttribPointer(s,3,e.FLOAT,!1,N*o,0),e.enableVertexAttribArray(r),e.vertexAttribPointer(r,3,e.FLOAT,!1,N*o,3*o),e.enableVertexAttribArray(a),e.vertexAttribPointer(a,3,e.FLOAT,!1,N*o,6*o)}setBathymetry(e){const t=this.gl;this.bathy=e;const o=-220,s=_+400,r=-400,a=C+400,i=300,c=240,l=(w,R,P,T,L)=>w<.15?R+(T-R)*(w/.15):w>.85?L+(P-L)*((w-.85)/.15):T+(L-T)*((w-.15)/.7),f=new Float32Array(i*c*7),h=(w,R)=>e.bed(Math.max(0,w),Math.min(C,Math.max(0,R)));for(let w=0;w<c;w++)for(let R=0;R<i;R++){const P=l(R/(i-1),o,s,-10,_+5),T=l(w/(c-1),r,a,-5,C+5),L=h(P,T),D=.5,G=(h(P+D,T)-h(P-D,T))/(2*D),I=(h(P,T+D)-h(P,T-D))/(2*D),bt=ie([-G,1,-I]),z=(w*i+R)*7;f[z]=P,f[z+1]=L,f[z+2]=T,f[z+3]=bt[0],f[z+4]=bt[1],f[z+5]=bt[2],f[z+6]=e.rock(Math.max(0,P),Math.min(C,Math.max(0,T)))}const d=new Uint32Array((i-1)*(c-1)*6);let b=0;for(let w=0;w<c-1;w++)for(let R=0;R<i-1;R++){const P=w*i+R;d[b++]=P,d[b++]=P+i,d[b++]=P+1,d[b++]=P+1,d[b++]=P+i,d[b++]=P+i+1}this.buildSkirt(h);const p=Hn(e),u=new Float32Array(f.length+p.length);u.set(f),u.set(p,f.length);const g=new Uint32Array(d.length+p.length/7);g.set(d);for(let w=0;w<p.length/7;w++)g[d.length+w]=i*c+w;this.bedVao||(this.bedVao=t.createVertexArray()),t.bindVertexArray(this.bedVao);const k=t.createBuffer();t.bindBuffer(t.ARRAY_BUFFER,k),t.bufferData(t.ARRAY_BUFFER,u,t.STATIC_DRAW);const M=this.bedProg,v=t.getAttribLocation(M,"aPos"),m=t.getAttribLocation(M,"aNrm"),y=t.getAttribLocation(M,"aRock");t.enableVertexAttribArray(v),t.vertexAttribPointer(v,3,t.FLOAT,!1,28,0),t.enableVertexAttribArray(m),t.vertexAttribPointer(m,3,t.FLOAT,!1,28,12),t.enableVertexAttribArray(y),t.vertexAttribPointer(y,1,t.FLOAT,!1,28,24);const A=t.createBuffer();t.bindBuffer(t.ELEMENT_ARRAY_BUFFER,A),t.bufferData(t.ELEMENT_ARRAY_BUFFER,g,t.STATIC_DRAW),this.bedCount=g.length,t.bindVertexArray(null),this.breakMap.fill(0),this.breakDirty=!0}buildSkirt(e){const t=this.gl,o=[],s=-9.5,r=V(0),a=V(E-1),i=(f,h)=>o.push(f,-.01,h,0,1,0,0,0,Math.max(0,-.01-e(f,h))),c=(f,h,d,b,p,u)=>{for(let g=0;g<u;g++)for(let k=0;k<p;k++){const M=f+(h-f)*k/p,v=f+(h-f)*(k+1)/p,m=d+(b-d)*g/u,y=d+(b-d)*(g+1)/u;i(M,m),i(M,y),i(v,m),i(v,m),i(M,y),i(v,y)}},l=2500;c(-l,s,-l,C+l,4,8),c(s,_+40,-260,r,70,14),c(s,_+40,a,C+260,70,14),c(s,_+40,-l,-260,4,2),c(s,_+40,C+260,C+l,4,2),t.bindBuffer(t.ARRAY_BUFFER,this.oceanVbo),t.bufferData(t.ARRAY_BUFFER,new Float32Array(o),t.STATIC_DRAW),this.oceanCount=o.length/N}addOnsets(e){for(let s=0;s<e.length;s+=3){const r=e[s]/_*260,a=e[s+1]/C*128,i=e[s+2];for(let c=-1;c<=1;c++)for(let l=-2;l<=2;l++){const f=Math.round(r+l),h=Math.round(a+c);if(f<0||f>=260||h<0||h>=128)continue;const d=Math.exp(-(l*l)/2-c*c),b=(h*260+f)*2;this.breakMap[b]=Math.min(1,this.breakMap[b]+.22*d),this.breakMap[b+1]=this.breakMap[b+1]*.9+i*.1}}e.length&&(this.breakDirty=!0)}uploadBreak(){const e=this.gl,t=260*128;for(let o=0;o<t;o++)this.breakBytes[4*o]=Math.round(this.breakMap[2*o]*255),this.breakBytes[4*o+1]=Math.round(this.breakMap[2*o+1]*255),this.breakBytes[4*o+3]=255;e.bindTexture(e.TEXTURE_2D,this.breakTex),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,260,128,0,e.RGBA,e.UNSIGNED_BYTE,this.breakBytes),this.breakDirty=!1}resize(){const e=Math.min(window.devicePixelRatio||1,2),t=Math.floor(this.canvas.clientWidth*e),o=Math.floor(this.canvas.clientHeight*e);(this.canvas.width!==t||this.canvas.height!==o)&&(this.canvas.width=t,this.canvas.height=o)}setCommon(e,t,o,s,r){const a=this.gl;a.useProgram(e);const i=c=>a.getUniformLocation(e,c);a.uniformMatrix4fv(i("uVP"),!1,o),a.uniform3fv(i("uSun"),this.sun),a.uniform3fv(i("uCam"),t.eye),a.uniform1f(i("uTime"),s),a.uniform1f(i("uCut"),r)}render(e,t,o,s,r){const a=this.gl;this.resize();const i=this.canvas.width,c=this.canvas.height;a.viewport(0,0,i,c);const l=zn(e.fov*Math.PI/180,i/c,.3,4e3),f=Vn(e.eye,e.target,[0,1,0]);if(this.yScale!==1)for(let b=4;b<8;b++)f[b]*=this.yScale;const h=$n(l,f);this.lastInvVP=ce(h);const d=r.on?V(r.slice):1e9;a.clearColor(.6,.8,.95,1),a.clearStencil(0),a.clear(a.COLOR_BUFFER_BIT|a.DEPTH_BUFFER_BIT|a.STENCIL_BUFFER_BIT),a.disable(a.DEPTH_TEST),a.disable(a.BLEND),this.setCommon(this.skyProg,e,h,s,d),a.uniformMatrix4fv(a.getUniformLocation(this.skyProg,"uInvVP"),!1,ce(h)),a.bindVertexArray(this.skyVao),a.drawArrays(a.TRIANGLES,0,3),a.enable(a.DEPTH_TEST),a.depthFunc(a.LEQUAL),a.disable(a.CULL_FACE),this.bedVao&&(this.breakDirty&&this.uploadBreak(),this.setCommon(this.bedProg,e,h,s,d),a.uniform1f(a.getUniformLocation(this.bedProg,"uContours"),this.contours?1:0),a.uniform1f(a.getUniformLocation(this.bedProg,"uBreakOn"),this.showBreak?1:0),a.uniform1f(a.getUniformLocation(this.bedProg,"uDepthColor"),this.depthColor?1:0),a.uniform2f(a.getUniformLocation(this.bedProg,"uDomain"),_,C),a.activeTexture(a.TEXTURE0),a.bindTexture(a.TEXTURE_2D,this.breakTex),a.uniform1i(a.getUniformLocation(this.bedProg,"uBreak"),0),a.bindVertexArray(this.bedVao),a.drawElements(a.TRIANGLES,this.bedCount,a.UNSIGNED_INT,0)),r.on&&this.bathy&&this.drawCaps(e,h,s,r.slice,r.poly),a.enable(a.BLEND),a.blendFunc(a.ONE,a.ONE_MINUS_SRC_ALPHA),this.setCommon(this.waterProg,e,h,s,d),a.uniform1f(a.getUniformLocation(this.waterProg,"uBreakOn"),this.breakOnWater?1:0),a.uniform1f(a.getUniformLocation(this.waterProg,"uXray"),this.xray||this.depthColor?1:0),a.uniform2f(a.getUniformLocation(this.waterProg,"uDomain"),_,C),a.activeTexture(a.TEXTURE0),a.bindTexture(a.TEXTURE_2D,this.breakTex),a.uniform1i(a.getUniformLocation(this.waterProg,"uBreak"),0),a.bindBuffer(a.ARRAY_BUFFER,this.waterVbo),a.bufferSubData(a.ARRAY_BUFFER,0,t),a.bindVertexArray(this.waterVao),a.drawElements(a.TRIANGLES,this.waterCount,a.UNSIGNED_INT,0),r.on||(a.bindVertexArray(this.oceanVao),a.drawArrays(a.TRIANGLES,0,this.oceanCount)),o.count&&(a.depthMask(!1),a.useProgram(this.sprayProg),a.uniformMatrix4fv(a.getUniformLocation(this.sprayProg,"uVP"),!1,h),a.uniform1f(a.getUniformLocation(this.sprayProg,"uScale"),c*.5),a.bindBuffer(a.ARRAY_BUFFER,this.sprayVbo),a.bufferSubData(a.ARRAY_BUFFER,0,o.p.subarray(0,o.count*4)),a.bindVertexArray(this.sprayVao),a.drawArrays(a.POINTS,0,o.count),a.depthMask(!0)),this.ovlCount&&(a.disable(a.DEPTH_TEST),a.useProgram(this.ovlProg),a.uniformMatrix4fv(a.getUniformLocation(this.ovlProg,"uVP"),!1,h),a.bindVertexArray(this.ovlVao),a.drawArrays(a.TRIANGLES,0,this.ovlCount),a.enable(a.DEPTH_TEST)),a.disable(a.BLEND),a.bindVertexArray(null)}setOverlay(e,t){const o=this.gl;o.bindBuffer(o.ARRAY_BUFFER,this.ovlVbo),o.bufferData(o.ARRAY_BUFFER,e.subarray(0,t*7),o.DYNAMIC_DRAW),this.ovlCount=t}pickGround(e,t){const o=this.lastInvVP;if(!o)return null;const s=this.canvas.getBoundingClientRect(),r=(e-s.left)/s.width*2-1,a=1-(t-s.top)/s.height*2,i=d=>{const b=[r,a,d,1],p=[0,0,0,0];for(let u=0;u<4;u++)for(let g=0;g<4;g++)p[u]+=o[g*4+u]*b[g];return[p[0]/p[3],p[1]/p[3],p[2]/p[3]]},c=i(-1),l=i(1),f=l[1]-c[1];if(Math.abs(f)<1e-9)return null;const h=-c[1]/f;return h<0||h>1?null:[c[0]+(l[0]-c[0])*h,c[2]+(l[2]-c[2])*h]}drawCaps(e,t,o,s,r){const a=this.gl,i=this.bathy,c=V(s),l=-16,f=[];for(let P=0;P<r.length;P+=2)f.push(r[P],Math.max(r[P+1],l+.01));const h=f[f.length-2],d=f[0];f.push(h,l,d,l);const b=f.length/2,p=[],u=d,g=l-1;for(let P=0;P<b;P++){const T=(P+1)%b;p.push(u,g,f[2*P],f[2*P+1],f[2*T],f[2*T+1])}const k=[],M=-10,v=_+10,m=360;let y=M,A=i.bed(0,c);for(let P=1;P<=m;P++){const T=M+(v-M)*P/m,L=i.bed(Math.max(0,T),c);k.push(y,A,y,l,T,L,T,L,y,l,T,l),y=T,A=L}const w=new Float32Array(p.length+k.length+12);w.set(p,0),w.set(k,p.length);const R=[M,l,v,l,M,12,M,12,v,l,v,12];w.set(R,p.length+k.length),a.bindBuffer(a.ARRAY_BUFFER,this.capVbo),a.bufferData(a.ARRAY_BUFFER,w,a.DYNAMIC_DRAW),a.bindVertexArray(this.capVao),this.setCommon(this.capProg,e,t,o,1e9),a.uniform1f(a.getUniformLocation(this.capProg,"uZ"),c),a.uniform4f(a.getUniformLocation(this.capProg,"uColor"),1,1,1,1),a.enable(a.STENCIL_TEST),a.stencilMask(128),a.stencilFunc(a.ALWAYS,128,255),a.stencilOp(a.KEEP,a.KEEP,a.REPLACE),a.uniform1f(a.getUniformLocation(this.capProg,"uMode"),1),a.drawArrays(a.TRIANGLES,p.length/2,k.length/2),a.colorMask(!1,!1,!1,!1),a.depthMask(!1),a.stencilMask(1),a.stencilFunc(a.ALWAYS,0,255),a.stencilOp(a.KEEP,a.KEEP,a.INVERT),a.drawArrays(a.TRIANGLES,0,p.length/2),a.colorMask(!0,!0,!0,!0),a.depthMask(!0),a.stencilFunc(a.EQUAL,1,255),a.stencilOp(a.KEEP,a.KEEP,a.KEEP),a.uniform1f(a.getUniformLocation(this.capProg,"uMode"),0),a.drawArrays(a.TRIANGLES,(p.length+k.length)/2,6),a.stencilMask(255),a.disable(a.STENCIL_TEST)}}function Hn(n){const e=[],t=(i,c,l,f=0,h=0)=>{const[d,b,p,u]=[Math.cos(f),Math.sin(f),Math.cos(h),Math.sin(h)];o(i,c,l,g=>{const k=g[0]*p-g[1]*u,M=g[0]*u+g[1]*p;return[k*d-g[2]*b,M,k*b+g[2]*d]})},o=(i,c,l,f)=>{for(let h=0;h<3;h++)for(const d of[-1,1]){const b=[0,0,0];b[h]=d;const p=f(b),u=(h+1)%3,g=(h+2)%3;for(const[k,M]of[[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){const v=[0,0,0];v[h]=d*c[h],v[u]=k*c[u],v[g]=M*c[g];const m=f(v);e.push(i[0]+m[0],i[1]+m[1],i[2]+m[2],p[0],p[1],p[2],l)}}};for(const{c:i,h:c,axes:l}of n.beams)o(i,c,2,f=>[0,1,2].map(h=>l[0][h]*f[0]+l[1][h]*f[1]+l[2][h]*f[2]));const s=n.structure;if(s?.kind!=="jetty")return e;if(s.footprint<8){const i=(s.tipX+s.endX)/2,c=n.bed(i,s.z)+.4,l=s.footprint+.25,f=(c+7.8)/2;for(let h=s.tipX-1;h<s.endX+6;h+=6)t([h+2.9,c-f,s.z],[2.95,f,l],3);return t([i+2.5,c-f-.1,s.z],[(s.endX-s.tipX)/2+3.3,f,l-.1],3),t([i+2,c+.15,s.z],[(s.endX-s.tipX)/2+3,.18,l*.75],3),e}let r=11;const a=()=>(r=(r*1103515245+12345)%2147483648,r/2147483648);for(let i=s.tipX-9;i<s.endX+4;i+=1.7)for(let c=-10;c<=10;c+=1.8){const l=i+(a()-.5)*1.2,f=s.z+c+(a()-.5)*1.2,h=.65+.55*a(),d=a()*3.14,b=(a()-.5)*1.2;n.rock(l,f)<.5||t([l,n.bed(l,f),f],[h,h*.75,h*.9],3,d,b)}return e}function ie(n){const e=Math.hypot(n[0],n[1],n[2])||1;return[n[0]/e,n[1]/e,n[2]/e]}function ce(n){const e=new Float32Array(16),t=n;e[0]=t[5]*t[10]*t[15]-t[5]*t[11]*t[14]-t[9]*t[6]*t[15]+t[9]*t[7]*t[14]+t[13]*t[6]*t[11]-t[13]*t[7]*t[10],e[4]=-t[4]*t[10]*t[15]+t[4]*t[11]*t[14]+t[8]*t[6]*t[15]-t[8]*t[7]*t[14]-t[12]*t[6]*t[11]+t[12]*t[7]*t[10],e[8]=t[4]*t[9]*t[15]-t[4]*t[11]*t[13]-t[8]*t[5]*t[15]+t[8]*t[7]*t[13]+t[12]*t[5]*t[11]-t[12]*t[7]*t[9],e[12]=-t[4]*t[9]*t[14]+t[4]*t[10]*t[13]+t[8]*t[5]*t[14]-t[8]*t[6]*t[13]-t[12]*t[5]*t[10]+t[12]*t[6]*t[9],e[1]=-t[1]*t[10]*t[15]+t[1]*t[11]*t[14]+t[9]*t[2]*t[15]-t[9]*t[3]*t[14]-t[13]*t[2]*t[11]+t[13]*t[3]*t[10],e[5]=t[0]*t[10]*t[15]-t[0]*t[11]*t[14]-t[8]*t[2]*t[15]+t[8]*t[3]*t[14]+t[12]*t[2]*t[11]-t[12]*t[3]*t[10],e[9]=-t[0]*t[9]*t[15]+t[0]*t[11]*t[13]+t[8]*t[1]*t[15]-t[8]*t[3]*t[13]-t[12]*t[1]*t[11]+t[12]*t[3]*t[9],e[13]=t[0]*t[9]*t[14]-t[0]*t[10]*t[13]-t[8]*t[1]*t[14]+t[8]*t[2]*t[13]+t[12]*t[1]*t[10]-t[12]*t[2]*t[9],e[2]=t[1]*t[6]*t[15]-t[1]*t[7]*t[14]-t[5]*t[2]*t[15]+t[5]*t[3]*t[14]+t[13]*t[2]*t[7]-t[13]*t[3]*t[6],e[6]=-t[0]*t[6]*t[15]+t[0]*t[7]*t[14]+t[4]*t[2]*t[15]-t[4]*t[3]*t[14]-t[12]*t[2]*t[7]+t[12]*t[3]*t[6],e[10]=t[0]*t[5]*t[15]-t[0]*t[7]*t[13]-t[4]*t[1]*t[15]+t[4]*t[3]*t[13]+t[12]*t[1]*t[7]-t[12]*t[3]*t[5],e[14]=-t[0]*t[5]*t[14]+t[0]*t[6]*t[13]+t[4]*t[1]*t[14]-t[4]*t[2]*t[13]-t[12]*t[1]*t[6]+t[12]*t[2]*t[5],e[3]=-t[1]*t[6]*t[11]+t[1]*t[7]*t[10]+t[5]*t[2]*t[11]-t[5]*t[3]*t[10]-t[9]*t[2]*t[7]+t[9]*t[3]*t[6],e[7]=t[0]*t[6]*t[11]-t[0]*t[7]*t[10]-t[4]*t[2]*t[11]+t[4]*t[3]*t[10]+t[8]*t[2]*t[7]-t[8]*t[3]*t[6],e[11]=-t[0]*t[5]*t[11]+t[0]*t[7]*t[9]+t[4]*t[1]*t[11]-t[4]*t[3]*t[9]-t[8]*t[1]*t[7]+t[8]*t[3]*t[5],e[15]=t[0]*t[5]*t[10]-t[0]*t[6]*t[9]-t[4]*t[1]*t[10]+t[4]*t[2]*t[9]+t[8]*t[1]*t[6]-t[8]*t[2]*t[5];let o=t[0]*e[0]+t[1]*e[4]+t[2]*e[8]+t[3]*e[12];o=o?1/o:0;for(let s=0;s<16;s++)e[s]*=o;return e}export{Jn as B,U as D,zt as G,_ as L,E as N,Zn as P,B as S,O as U,Qn as W,S as a,N as b,xn as c,oo as d,no as e,C as f,et as g,Kn as h,to as i,yn as j,eo as p,V as s,_t as w};
