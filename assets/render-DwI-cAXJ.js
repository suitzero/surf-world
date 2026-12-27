import{S as Ee}from"./prng-MTJuWSAa.js";const ut=(s,e,t=s)=>({arity:[1,1],doc:t,eval:([n])=>e(n),glsl:([n])=>`${s}(${n})`}),_t=(s,e,t)=>({arity:[2,1/0],doc:t,eval:n=>n.reduce((o,r)=>e(o,r)),glsl:n=>`(${n.join(` ${s} `)})`}),ee=(s,e)=>({arity:[2,1/0],doc:s,eval:t=>t.reduce((n,o)=>e(n,o)),glsl:t=>t.reduce((n,o)=>`${s}(${n}, ${o})`)}),ft={"+":_t("+",(s,e)=>s+e,"sum"),"-":{arity:[1,1/0],doc:"difference; negation with one argument",eval:s=>s.length===1?-s[0]:s.reduce((e,t)=>e-t),glsl:s=>s.length===1?`(-${s[0]})`:`(${s.join(" - ")})`},"*":_t("*",(s,e)=>s*e,"product"),"/":_t("/",(s,e)=>s/e,"quotient"),mod:{arity:[2,2],doc:"remainder with the sign of the divisor",eval:([s,e])=>s-e*Math.floor(s/e),glsl:([s,e])=>`mod(${s}, ${e})`},min:ee("min",Math.min),max:ee("max",Math.max),sin:ut("sin",Math.sin,"sine of radians"),cos:ut("cos",Math.cos,"cosine of radians"),tan:ut("tan",Math.tan,"tangent of radians"),abs:ut("abs",Math.abs),sqrt:ut("sqrt",Math.sqrt),floor:ut("floor",Math.floor)},zt={pi:Math.PI,tau:2*Math.PI},Re={op:"time",args:[]};function me(s,e){const[t,n]=ft[s].arity;if(e>=t&&e<=n)return null;const o=t===n?`${t}`:`at least ${t}`;return`'${s}' takes ${o} argument(s), got ${e}`}function It(s,e){return e.every(t=>typeof t=="number")?ft[s].eval(e):{op:s,args:e}}function At(s,e){return typeof s=="number"?s:s.op==="time"?e:ft[s.op].eval(s.args.map(t=>At(t,e)))}function Pt(s){if(typeof s=="number")return!0;if(!s||typeof s!="object")return!1;const{op:e,args:t}=s;return typeof e!="string"||!Array.isArray(t)?!1:e==="time"?t.length===0:Object.hasOwn(ft,e)&&me(e,t.length)===null&&t.every(Pt)}const Wt=[{name:"black",rgb:[0,0,0]},{name:"dark-blue",rgb:[29,43,83]},{name:"dark-purple",rgb:[126,37,83]},{name:"dark-green",rgb:[0,135,81]},{name:"brown",rgb:[171,82,54]},{name:"dark-gray",rgb:[95,87,79]},{name:"light-gray",rgb:[194,195,199]},{name:"white",rgb:[255,241,232]},{name:"red",rgb:[255,0,77]},{name:"orange",rgb:[255,163,0]},{name:"yellow",rgb:[255,236,39]},{name:"green",rgb:[0,228,54]},{name:"blue",rgb:[41,173,255]},{name:"lavender",rgb:[131,118,156]},{name:"pink",rgb:[255,119,168]},{name:"peach",rgb:[255,204,170]}],it=Wt.map(s=>s.name),Te=it.indexOf("white");function Le(s,e,t){let n=0,o=1/0;for(let r=0;r<Wt.length;r++){const[a,i,c]=Wt[r].rgb,l=(s-a)**2+(e-i)**2+(t-c)**2;l<o&&(o=l,n=r)}return n}function pe(s){if(typeof s=="string"){const e=it.indexOf(s);if(e<0)throw new Error(`Unknown color '${s}'`);return e}return Le(s[0]*255,s[1]*255,s[2]*255)}const Yt={cost:{type:"number",min:0,constant:!0,doc:"budget needed to draw this node"},fallback:{type:"node",doc:"cheaper geometry to draw when the budget is below :cost"}},Tt=s=>({type:"vec3",default:s,nonZero:!0,doc:"direction, need not be unit length"}),$={sphere:{category:"primitive",children:[0,0],doc:"ball",params:{radius:{type:"number",default:1,positive:!0,unit:"length",sample:[.2,1.5],doc:"radius"},center:{type:"vec3",default:[0,0,0],unit:"point",sample:[-1.5,1.5],doc:"center point"}}},box:{category:"primitive",children:[0,0],doc:"axis-aligned box at the origin",params:{size:{type:"vec3",default:[1,1,1],positive:!0,unit:"length",sample:[.1,1.5],doc:"HALF extents"}}},plane:{category:"primitive",children:[0,0],doc:"infinite half-space below the surface dot(p, normal) = -offset",params:{normal:{type:"vec3",default:[0,1,0],nonZero:!0,doc:"surface normal"},offset:{type:"number",default:0,unit:"length",sample:[.5,2],doc:"a floor at height y needs offset -y"}}},translate:{category:"transform",children:[1,1],doc:"move the child",params:{offset:{type:"vec3",default:[0,0,0],unit:"point",sample:[-2,2],doc:"displacement"}}},rotate:{category:"transform",children:[1,1],doc:"turn the child about an axis through the origin",params:{axis:Tt([0,1,0]),angle:{type:"number",default:0,sample:[-3.1,3.1],doc:"radians, counter-clockwise"}}},scale:{category:"transform",children:[1,1],doc:"resize the child uniformly",params:{factor:{type:"number",default:1,positive:!0,sample:[.4,1.6],doc:"scale factor"}}},repeat:{category:"transform",children:[1,1],doc:"copies of the child in a row, starting at the origin",params:{count:{type:"number",default:1,integer:!0,min:1,sample:[2,6],doc:"number of copies"},axis:Tt([1,0,0]),spacing:{type:"number",default:1,positive:!0,unit:"length",sample:[.5,2],doc:"distance between copies"}}},mirror:{category:"transform",children:[1,1],doc:"reflect the half of the child on the +axis side onto the other side",params:{axis:Tt([1,0,0])}},"radial-repeat":{category:"transform",children:[1,1],doc:"copies of the child around an axis; place the child off the axis, along +x for a y axis and along +y for an x or z axis",aliases:["radialRepeat"],params:{count:{type:"number",default:1,integer:!0,min:1,sample:[2,6],doc:"number of copies"},axis:Tt([0,1,0])}},union:{category:"csg",children:[1,1/0],doc:"all children together",params:{}},intersect:{category:"csg",children:[1,1/0],doc:"only where all children overlap",params:{}},subtract:{category:"csg",children:[1,1/0],doc:"first child minus all the others",params:{}},"smooth-union":{category:"csg",children:[1,1/0],doc:"union with a rounded seam",params:{k:{type:"number",default:.1,positive:!0,unit:"length",sample:[.1,.8],doc:"blend width"}}},material:{category:"modifier",children:[1,1],doc:"color the child; the innermost material wins",params:{color:{type:"color",default:"white",doc:"palette name, or [r g b] in 0..1"},roughness:{type:"number",default:.5,min:0,max:1,inert:!0,doc:"surface roughness"}}},refine:{category:"modifier",children:[1,1],doc:"level-of-detail switch between the child and :fallback",params:{}},scene:{category:"scene",children:[0,1/0],doc:"root of a program with a camera",params:{}},camera:{category:"scene-item",children:[0,0],doc:"viewpoint, looks at the origin; at most one, directly in scene",params:{position:{type:"vec3",default:[0,0,2.5],nonZero:!0,sample:[[-1.5,1.5],[-1,2],[2,3.5]],doc:"eye position"},fov:{type:"number",default:45,min:1,max:179,sample:[35,60],doc:"vertical field of view in degrees, top of the picture to the bottom"},fill:{type:"number",positive:!0,max:1,constant:!0,noSample:!0,doc:"move the camera along :position until the frame fills this fraction of the picture height"}}},light:{category:"scene-item",children:[0,0],inert:!0,doc:"light source, directly in scene",params:{color:{type:"color",default:"white",doc:"light color"},intensity:{type:"number",default:1,min:0,doc:"brightness"}}}},Se=new Map(Object.entries($).flatMap(([s,e])=>(e.aliases??[]).map(t=>[t,s])));function bt(s){return Object.hasOwn($,s)?s:Se.get(s)}function Et(s){return s.category!=="scene"&&s.category!=="scene-item"}function $t(s,e){const t=bt(s);if(!t)return;const n=$[t];if(Object.hasOwn(n.params,e))return n.params[e];if(Et(n)&&Object.hasOwn(Yt,e))return Yt[e]}function H(s,e){return s.params[e]??$t(s.type,e)?.default}function Ne(s,e){let t=Array.from({length:e.length+1},(n,o)=>o);for(let n=1;n<=s.length;n++){const o=[n];for(let r=1;r<=e.length;r++)o[r]=Math.min(t[r]+1,o[r-1]+1,t[r-1]+(s[n-1]===e[r-1]?0:1));t=o}return t[e.length]}function jt(s,e){let t,n=3;for(const o of e){const r=Ne(s.slice(0,40).toLowerCase(),o.toLowerCase());r<n&&(t=o,n=r)}return t?`. Did you mean '${t}'?`:""}function Fe(s){return`Unknown node '${s}'${jt(s,Object.keys($))}`}function be(s,e){const t=$[s],n=[...Object.keys(t.params),...Et(t)?Object.keys(Yt):[]],o=n.length?`valid parameters: ${n.map(r=>`:${r}`).join(" ")}`:"it takes no parameters";return`Unknown parameter ':${e}' for '${s}' (${o})`}const ze=.001;function Ie(s,e){const t=$t(s.type,e),n=H(s,e);if(!t)return n;const o=r=>{if(typeof r=="number")return r;let a=r;return t.positive&&(a=It("max",[a,ze])),t.min!==void 0&&(a=It("max",[a,t.min])),t.max!==void 0&&(a=It("min",[a,t.max])),a};return t.type==="number"?o(n):t.type==="vec3"?n.map(o):n}function ne(s,e){return typeof e!="number"?s.integer||s.constant?"must not depend on 'time'":null:Number.isFinite(e)?s.integer&&!Number.isInteger(e)?`must be a whole number, got ${e}`:s.positive&&e<=0?`must be greater than 0, got ${e}`:s.min!==void 0&&e<s.min?`must be at least ${s.min}, got ${e}`:s.max!==void 0&&e>s.max?`must be at most ${s.max}, got ${e}`:null:"must be a finite number"}function ge(s,e){const t=Array.isArray(e)&&e.length===3&&e.every(Pt);switch(s.type){case"number":return Pt(e)?ne(s,e):"must be a number";case"vec3":{if(!t)return"must be a vector of 3 numbers like [x y z]";const n=e;for(const o of n){const r=ne(s,o);if(r)return r}return s.nonZero&&n.every(o=>o===0)?"must not be the zero vector":null}case"color":return typeof e=="string"?it.includes(e)?null:`has unknown color '${e}' (palette: ${it.join(" ")})`:t?e.every(n=>typeof n=="number"&&n>=0&&n<=1)?null:"must have constant r g b between 0 and 1":"must be a palette name or [r g b]";case"node":return"must be a node"}}function ve(s){const e=$[s.type],[t,n]=e.children;let o=0;for(let r=0;r<s.children.length;r++){const a=s.children[r],i=$[a.type];if(i.category==="scene")return{message:"'scene' is only allowed at the root",childIndex:r};if(i.category==="scene-item"&&s.type!=="scene")return{message:`'${a.type}' is only allowed directly inside 'scene'`,childIndex:r};if(a.type==="camera"&&++o>1)return{message:"'scene' takes at most one camera",childIndex:r}}if(s.children.length>n){const r=n===1?"; wrap them in (union ...)":"";return{message:`'${s.type}' takes at most ${n} child node(s)${r}`,childIndex:n}}return s.children.length<t?{message:`'${s.type}' needs at least ${t} child node(s)`}:s.params.cost===void 0!=(s.params.fallback===void 0)?{message:`'${s.type}' needs :cost and :fallback together`}:null}function qt(s,e="root",t=!0){const n=(i,c=e)=>{throw new Error(`Invalid GFL AST at ${c}: ${i}`)};(!s||typeof s!="object"||typeof s.type!="string"||!Array.isArray(s.children)||!s.params||typeof s.params!="object")&&n("not a node");const o=bt(s.type)??n(Fe(s.type));t&&$[o].category==="scene-item"&&n(`'${o}' cannot be the root`);for(const[i,c]of Object.entries(s.params)){if(c===void 0)continue;const l=$t(o,i)??n(be(o,i));if(l.type==="node"){qt(c,`${e}.${i}`,!1);const f=bt(c.type);Et($[f])||n(`:${i} must be geometry, got '${f}'`)}else{const f=ge(l,c);f&&n(`Parameter ':${i}' ${f}`)}}s.children.forEach((i,c)=>qt(i,`${e}.${c}`,!1));const r={...s,type:o,children:s.children.map(i=>({...i,type:bt(i.type)}))},a=ve(r);a&&n(a.message,a.childIndex===void 0?e:`${e}.${a.childIndex}`)}function Ve(s,e){let t=s;for(;;)if(t.params.fallback&&e<t.params.cost)t=t.params.fallback;else if(t.type==="refine")t=t.children[0];else return t}const oe={type:"camera",children:[],params:{},cost:0};function Ce(s){if(s.type!=="scene")return{camera:oe,geometry:s};const e=s.children.find(n=>n.type==="camera")??oe,t=s.children.filter(n=>n.type!=="camera"&&n.type!=="light");return t.length<=1?{camera:e,geometry:t[0]??null}:{camera:e,geometry:{type:"union",children:t,params:{},cost:0}}}const K=(s,e)=>s[0]*e[0]+s[1]*e[1]+s[2]*e[2],Ht=(s,e)=>[s[1]*e[2]-s[2]*e[1],s[2]*e[0]-s[0]*e[2],s[0]*e[1]-s[1]*e[0]],nt=s=>{const e=Math.sqrt(K(s,s));return[s[0]/e,s[1]/e,s[2]/e]},ot=(s,e,t)=>[s[0]+e[0]*t,s[1]+e[1]*t,s[2]+e[2]*t];function wt(s,e,t){const n=Math.cos(t);return ot(ot([s[0]*n,s[1]*n,s[2]*n],Ht(e,s),Math.sin(t)),e,K(e,s)*(1-n))}function Bt(s,e,t,n){return{dist:e,material:()=>s,fromUnit:n,moveTo:(o,r)=>r.fromUnit(t(o))}}function dt(s,e,t,{distScale:n=1,copyAt:o=()=>0}={}){return{dist:r=>s.dist(e(r))*n,material:r=>s.material(e(r)),child:s,toWorld:t,moveTo:(r,a)=>{const i=a;return i.toWorld(s.moveTo(e(r),i.child),o(r))}}}function Gt(s,e,t){const n=Ie(s,e);return Array.isArray(n)?n.map(o=>At(o,t)):Pt(n)?At(n,t):n}function Vt(s,e,t,n){const o=Ve(s,e),r=i=>Gt(o,i,t),a=()=>Vt(o.children[0],e,t,n);switch(o.type){case"sphere":{const[i,c,l]=r("center"),f=r("radius");return Bt(n,h=>{const d=h[0]-i,p=h[1]-c,b=h[2]-l;return Math.sqrt(d*d+p*p+b*b)-f},h=>[(h[0]-i)/f,(h[1]-c)/f,(h[2]-l)/f],h=>[h[0]*f+i,h[1]*f+c,h[2]*f+l])}case"box":{const[i,c,l]=r("size");return Bt(n,f=>{const h=Math.abs(f[0])-i,d=Math.abs(f[1])-c,p=Math.abs(f[2])-l,b=Math.max(h,0),g=Math.max(d,0),x=Math.max(p,0);return Math.sqrt(b*b+g*g+x*x)+Math.min(Math.max(h,d,p),0)},f=>[f[0]/i,f[1]/c,f[2]/l],f=>[f[0]*i,f[1]*c,f[2]*l])}case"plane":{const i=nt(r("normal")),c=r("offset");return Bt(n,l=>K(l,i)+c,l=>ot(l,i,c),l=>ot(l,i,-c))}case"translate":{const i=r("offset");return dt(a(),c=>[c[0]-i[0],c[1]-i[1],c[2]-i[2]],c=>ot(c,i,1))}case"scale":{const i=r("factor");return dt(a(),c=>[c[0]/i,c[1]/i,c[2]/i],c=>[c[0]*i,c[1]*i,c[2]*i],{distScale:i})}case"rotate":{const i=nt(r("axis")),c=r("angle");return dt(a(),l=>wt(l,i,-c),l=>wt(l,i,c))}case"repeat":{const i=nt(r("axis")),c=r("spacing"),l=r("count")-1,f=h=>Math.min(Math.max(Math.floor(K(h,i)/c+.5),0),l);return dt(a(),h=>ot(h,i,-f(h)*c),(h,d)=>ot(h,i,d*c),{copyAt:f})}case"mirror":{const i=nt(r("axis")),c=l=>ot(l,i,-2*K(l,i));return dt(a(),l=>K(l,i)<0?c(l):l,(l,f)=>f?c(l):l,{copyAt:l=>K(l,i)<0?1:0})}case"radial-repeat":{const i=nt(r("axis")),c=nt(Ht(Math.abs(i[1])<.999?[0,1,0]:[1,0,0],i)),l=Ht(i,c),f=2*Math.PI/r("count"),h=d=>Math.floor(Math.atan2(K(d,c),K(d,l))/f+.5);return dt(a(),d=>wt(d,i,h(d)*f),(d,p)=>wt(d,i,-p*f),{copyAt:h})}case"material":return Vt(o.children[0],e,t,pe(r("color")));case"union":case"intersect":case"subtract":case"smooth-union":return o.children.map(i=>Vt(i,e,t,n)).reduce($e[o.type](r("k")));default:throw new Error(`No interpretation for node '${o.type}'`)}}const Lt=(s,e)=>(t,n)=>{const o=r=>e(t.dist(r),n.dist(r));return{a:t,b:n,dist:r=>s(t.dist(r),n.dist(r)),material:r=>(o(r)?n:t).material(r),moveTo:(r,a)=>o(r)?n.moveTo(r,a.b):t.moveTo(r,a.a)}},$e={union:()=>Lt((s,e)=>Math.min(s,e),(s,e)=>e<s),intersect:()=>Lt((s,e)=>Math.max(s,e),(s,e)=>e>s),subtract:()=>Lt((s,e)=>Math.max(s,-e),(s,e)=>-e>s),"smooth-union":s=>Lt((e,t)=>{const n=Math.min(Math.max(.5+.5*(t-e)/s,0),1);return t*(1-n)+e*n-s*n*(1-n)},(e,t)=>t<e)};function De(s,{budget:e=1/0,time:t=0}={}){qt(s);const{camera:n,geometry:o}=Ce(s);return{field:o&&Vt(o,e,t,Te),camera:{position:Gt(n,"position",t),fov:Gt(n,"fov",t)}}}class ht extends Error{line;column;constructor(e,t,n){super(`${e} at line ${t}, column ${n}`),this.name="ParseError",this.line=t,this.column=n}}const _e=/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/,se=200;function Be(s){const e=[];let t=1,n=1,o=0;const r=()=>{s[o]===`
`?(t++,n=1):n++,o++};for(;o<s.length;){const a=s[o],i={line:t,column:n};if(/\s/.test(a))r();else if(a===";")for(;o<s.length&&s[o]!==`
`;)r();else if(a==="("||a==="[")e.push({type:"LPAREN",value:a,...i}),r();else if(a===")"||a==="]")e.push({type:"RPAREN",value:a,...i}),r();else if(a==='"'){let c="";for(r();o<s.length&&s[o]!=='"';)c+=s[o],r();if(o>=s.length)throw new ht("Unterminated string literal",i.line,i.column);r(),e.push({type:"STRING",value:c,...i})}else{let c="";for(;o<s.length&&!/[\s()[\]";]/.test(s[o]);)c+=s[o],r();c.startsWith(":")?e.push({type:"KEYWORD",value:c.slice(1),...i}):e.push({type:_e.test(c)?"NUMBER":"SYMBOL",value:c,...i})}}return{tokens:e,end:{line:t,column:n}}}function Oe(s){const{tokens:e,end:t}=Be(s);if(e.length===0)throw new ht("Empty program",t.line,t.column);let n=0;function o(a){const i=e[n++],{line:c,column:l}=i;switch(i.type){case"NUMBER":return{kind:"number",value:Number(i.value),line:c,column:l};case"SYMBOL":return{kind:"symbol",value:i.value,line:c,column:l};case"STRING":return{kind:"string",value:i.value,line:c,column:l};case"KEYWORD":return{kind:"keyword",value:i.value,line:c,column:l};case"RPAREN":throw new ht(`Unexpected '${i.value}'`,c,l)}if(a>=se)throw new ht(`Program is nested deeper than ${se} levels`,c,l);const f=i.value,h=f==="("?")":"]",d=[];for(;n<e.length&&e[n].type!=="RPAREN";)d.push(o(a+1));if(n>=e.length)throw new ht(`Unterminated '${f}'`,c,l);const p=e[n++];if(p.value!==h)throw new ht(`Expected '${h}', got '${p.value}'`,p.line,p.column);return{kind:"list",open:f,items:d,line:c,column:l}}const r=[];for(;n<e.length;)r.push(o(0));return r}const Ue=/^[+0-7-]*$/,Xe=/^[0-7]*$/;function We(s){return Ue.test(s)}function Ye(s){let e="";for(const t of s)if(t==="+"||t==="-")e+=t;else{const n=Number(t);for(let o=2;o>=0;o--)e+=n&1<<o?"+":"-"}return e}function je(s){return Xe.test(s)}function qe(s){let e=0,t=1,n=!1;for(let o=0;o<s.length;o++)o>0&&s[o]!==s[o-1]&&(n=!0),n&&(t/=2),e+=s[o]==="+"?t:-t;return e}function He(s,e){return s.slice(0,Math.max(e,Math.min(1,s.length)))}const xe={center:[0,0,0],half:1};function Ge(s){return[s&1?1:-1,s&2?1:-1,s&4?1:-1]}function Ke(s){const e=[0,0,0];let t=.5;for(const n of s){const o=Ge(Number(n));for(let r=0;r<3;r++)e[r]+=o[r]*t;t/=2}return e}function Ze(s,e=xe){const t=Ke(s);return[0,1,2].map(n=>e.center[n]+e.half*t[n])}const Ct=s=>typeof s=="number",St=s=>Array.isArray(s)&&s.length===3&&s.every(Ct);function Je(s){return{min:[0,1,2].map(e=>Math.min(...s.map(t=>t.min[e]))),max:[0,1,2].map(e=>Math.max(...s.map(t=>t.max[e])))}}function Qe(s){return{min:[0,1,2].map(e=>Math.max(...s.map(t=>t.min[e]))),max:[0,1,2].map(e=>Math.min(...s.map(t=>t.max[e])))}}function lt(s){const e=()=>{const t=s.children.map(lt);return t.every(n=>n!==null)?t:null};switch(s.type){case"sphere":{const t=H(s,"center"),n=H(s,"radius");return!St(t)||!Ct(n)?null:{min:t.map(o=>o-n),max:t.map(o=>o+n)}}case"box":{const t=H(s,"size");return St(t)?{min:t.map(n=>-n),max:[...t]}:null}case"plane":{const t=H(s,"normal"),n=H(s,"offset");if(!St(t)||!Ct(n)||t[0]!==0||t[2]!==0||!(t[1]>0))return null;const o=-n/t[1];return{min:[-1/0,-1/0,-1/0],max:[1/0,o,1/0]}}case"translate":{const t=H(s,"offset"),n=lt(s.children[0]);return!St(t)||!n?null:{min:n.min.map((o,r)=>o+t[r]),max:n.max.map((o,r)=>o+t[r])}}case"scale":{const t=H(s,"factor"),n=lt(s.children[0]);return!Ct(t)||!n?null:{min:n.min.map(o=>o*t),max:n.max.map(o=>o*t)}}case"material":return lt(s.children[0]);case"refine":return lt(s.children[0]);case"union":case"smooth-union":{const t=e();return t&&Je(t)}case"intersect":{const t=e();return t&&Qe(t)}case"subtract":return lt(s.children[0]);default:return null}}const tn=s=>s.min.map((e,t)=>(e+s.max[t])/2);function ae(s){return .5/Math.tan(s*Math.PI/360)}const ct={size:1e4,depth:400,steps:2e5},en=/^[A-Za-z_][\w-]*$/;function R(s,e){throw new ht(s,e.line,e.column)}function st(s){return s.kind==="list"?s.open==="("?"a (...) form":"a [...] vector":s.kind==="keyword"?`':${s.value}'`:`'${s.value}'`}function Z(s){return s.kind==="list"&&s.items.length>0?s.items[0]:s}function nn(s){return bt(s)!==void 0||Object.hasOwn(ft,s)||Object.hasOwn(zt,s)||it.includes(s)||["time","let","define","frame","on","fill"].includes(s)}function Ot(s){return(s.kind!=="symbol"||!en.test(s.value))&&R(`Expected a name, got ${st(s)}`,s),nn(s.value)&&R(`'${s.value}' is a built-in name and cannot be redefined`,s),s.value}class on{steps=0;frame=xe;camera=null;depth;constructor(e={}){this.depth=e.depth??1/0}extent=new WeakMap;track(e,t,n){let o=1,r=0;for(const a of t.flat()){const i=a&&typeof a=="object"?this.extent.get(a):void 0;o+=i?.size??0,r=Math.max(r,i?.depth??0)}return o>ct.size&&R(`Program expands to more than ${ct.size} nodes`,n),r>=ct.depth&&R(`Program is nested deeper than ${ct.depth} levels after expansion`,n),this.extent.set(e,{size:o,depth:r+1}),e}evaluate(e,t,n){switch(++this.steps>ct.steps&&R("Program takes too long to expand",e),n>ct.depth&&R(`Calls are nested deeper than ${ct.depth} levels`,e),e.kind){case"number":return{kind:"number",value:e.value};case"string":return{kind:"string",value:e.value};case"keyword":return R(`Unexpected ${st(e)}`,e);case"symbol":return this.lookup(e.value,e,t)}if(e.open==="[")return{kind:"vector",value:e.items.map(l=>this.number(l,t,n+1))};const[o]=e.items;if(!o||o.kind!=="symbol")return R(o?`Expected a name after "(", got ${st(o)}; vectors are written [x y z]`:"Empty ()",e);const r=o.value;if(r==="let")return this.letForm(e,t,n);if(r==="frame")return this.frameForm(e,t,n);if(r==="on")return{kind:"node",value:this.onForm(e,t,n)};if(r==="fill")return{kind:"node",value:this.fillForm(e,t,n)};if(r==="define")return R("'define' is only allowed at the top level, before the scene",o);const a=t.get(r);if(a)return this.call(r,a,e,t,n);if(Object.hasOwn(ft,r)){const l=e.items.slice(1).map(d=>this.number(d,t,n+1)),f=me(r,l.length);f&&R(f,o);const h=It(r,l);return typeof h!="number"?{kind:"number",value:this.track(h,l,e)}:Number.isFinite(h)?{kind:"number",value:h}:R(`(${r} ...) is not a finite number`,e)}const i=bt(r);if(i)return{kind:"node",value:this.nodeForm(i,e,t,n)};const c=jt(r,[...Object.keys($),...Object.keys(ft),...t.keys()]);return R(`Unknown node '${r}'${c}`,o)}lookup(e,t,n){const o=n.get(e);return o?((o.kind==="self"||o.kind==="function")&&R(`'${e}' is a function; call it like (${e} ...)`,t),o):e==="time"?{kind:"number",value:Re}:e.startsWith("~")?{kind:"number",value:this.surreal(e,t)}:e.startsWith("@")?{kind:"vector",value:this.address(e,t)}:Object.hasOwn(zt,e)?{kind:"number",value:zt[e]}:it.includes(e)?{kind:"string",value:e}:R(`Unknown name '${e}'${jt(e,["time",...Object.keys(zt),...n.keys()])}`,t)}surreal(e,t){const n=e.slice(1);if(n.includes(".")){/^[+-]?\d+\.\d+$/.test(n)||R(`Frame decimal '${e}' must look like ~0.6 or ~-1.25`,t);const o=n.indexOf("."),r=n.slice(0,o+1+Math.max(1,Math.min(this.depth,n.length)));return this.frame.half*Number(r)}return We(n)||R(`Surreal literal '${e}' may only contain + - and the digits 0 to 7 after the ~`,t),this.frame.half*qe(He(Ye(n),this.depth))}address(e,t){const n=e.slice(1);return je(n)||R(`Address '${e}' may only contain the digits 0 to 7 after the @`,t),Ze(n.slice(0,this.depth),this.frame)}frameForm(e,t,n){const[o,...r]=e.items,a="'frame' is written (frame :at [x y z] :size half body)";let i=this.frame.center,c=this.frame.half;const l=new Set;let f=0;for(;f<r.length&&r[f].kind==="keyword";f+=2){const p=r[f],b=r[f+1];p.value!=="at"&&p.value!=="size"&&R(`Unknown parameter ':${p.value}' for 'frame' (valid parameters: :at :size)`,p),l.has(p.value)&&R(`Duplicate parameter ':${p.value}'`,p),l.add(p.value),(!b||b.kind==="keyword")&&R(`Expected value for parameter ':${p.value}'`,p);const g=this.evaluate(b,t,n+1);p.value==="at"?((g.kind!=="vector"||!g.value.every(x=>typeof x=="number"))&&R("Parameter ':at' must be a constant place like @35 or [x y z]",b),i=g.value):((g.kind!=="number"||typeof g.value!="number"||!(g.value>0))&&R("Parameter ':size' must be a constant number greater than 0",b),c=g.value)}const h=r[f];(!h||r.length>f+1)&&R(a,r[f+1]??o);const d=this.frame;this.frame={center:i,half:c};try{return this.evaluate(h,t,n+1)}finally{this.frame=d}}placed(e,t,n,o){return e.map(r=>{const a=this.node(r,t,n+1);Et($[a.type])||R(`'${o}' places geometry, got '${a.type}'`,Z(r));const i=lt(a);return i||R(`'${o}' needs the size of this shape, which only constant spheres, boxes, floors, moves, scales, materials and CSG of them have (no rotate, repeat or time)`,Z(r)),{node:a,box:i,form:r}})}wrap(e,t,n,o){const r={type:e,params:t,children:n,cost:1+n.reduce((a,i)=>a+i.cost,0)};return this.track(r,n,o)}onForm(e,t,n){const[o,...r]=e.items;r.length<2&&R("'on' is written (on support item ...): the items rest on top of the support",o);const[a,...i]=this.placed(r,t,n,"on"),c=a.box.max[1];Number.isFinite(c)||R("'on' needs a support with a top, like a box or a floor plane",Z(a.form));const l=i.map(({node:f,box:h})=>{const d=c-h.min[1];return d===0?f:this.wrap("translate",{offset:[0,d,0]},[f],o)});return this.wrap("union",{},[a.node,...l],o)}fillForm(e,t,n){const[o,r,a,i]=e.items;(!r||!a||i)&&R("'fill' is written (fill fraction item), like (fill 0.33 ...) or (fill (/ 1 3) ...)",i??o);const c=this.number(r,t,n+1);(typeof c!="number"||!(c>0&&c<=1))&&R("The fraction in 'fill' must be a constant number above 0 and at most 1",r),this.camera||R("'fill' measures against the camera, so put (camera ...) before it in the scene",o);const[{node:l,box:f}]=this.placed([a],t,n,"fill"),h=f.max[1]-f.min[1];(!(h>0)||!Number.isFinite(h))&&R("'fill' needs an item with a finite height",Z(a));const{position:d,fov:p}=this.camera,b=tn(f),g=Math.hypot(...d),x=d.reduce((u,M,w)=>u+(b[w]-M)*(-M/g),0);x>0||R("'fill' needs the item in front of the camera",Z(a));const m=ae(p),y=c*x/(m*h),v=b.map(u=>-u),E=this.wrap("translate",{offset:v},[l],o),A=this.wrap("scale",{factor:y},[E],o);return this.wrap("translate",{offset:b},[A],o)}number(e,t,n){const o=this.evaluate(e,t,n);return o.kind==="number"?o.value:R(`Expected a number, got ${st(e)}`,e)}node(e,t,n){const r=e.kind==="symbol"||e.kind==="list"&&e.open==="("?this.evaluate(e,t,n):void 0;return r?.kind==="node"?r.value:R(`Expected a node like (sphere ...), got ${st(e)}`,e)}letForm(e,t,n){const[o,r,a,i]=e.items;if(!r||r.kind!=="list"||!a||i)return R("'let' is written (let ((name value) ...) body)",i??o);const c=new Map(t);for(const l of r.items){(l.kind!=="list"||l.items.length!==2)&&R(`Expected a (name value) pair, got ${st(l)}`,l);const f=Ot(l.items[0]);c.set(f,this.evaluate(l.items[1],c,n+1))}return this.evaluate(a,c,n+1)}call(e,t,n,o,r){const a=n.items[0];if(t.kind==="self")return R(`Function '${e}' cannot call itself`,a);if(t.kind!=="function")return R(`'${e}' is not a function; write it without parentheses`,a);const i=t.value;i.used=!0;const c=n.items.slice(1);c.length!==i.params.length&&R(`'${e}' takes ${i.params.length} argument(s) (${i.params.join(" ")}), got ${c.length}`,a);const l=new Map(i.env);return i.params.forEach((f,h)=>l.set(f,this.evaluate(c[h],o,r+1))),this.evaluate(i.body,l,r+1)}define(e,t){const[n,o,r,a]=e.items;if(!o||!r||a)return R("'define' is written (define name value) or (define (name param ...) body)",a??n);const i=o.kind==="list",c=i?o.items[0]??R("Expected a function name",o):o,l=Ot(c);t.has(l)&&R(`'${l}' is already defined`,c);const f=new Map(t);if(!i)return{env:f.set(l,this.evaluate(r,t,0))};const h=[];for(const p of o.items.slice(1)){const b=Ot(p);h.includes(b)&&R(`Duplicate parameter name '${b}'`,p),h.push(b)}const d={name:l,params:h,body:r,env:new Map(t).set(l,{kind:"self"}),used:!1};return{env:f.set(l,{kind:"function",value:d}),func:d}}param(e,t,n,o,r){if(t.type==="node"){const l=this.node(n,o,r);return Et($[l.type])||R(`Parameter ':${e}' must be geometry, got '${l.type}'`,Z(n)),l}const a=this.evaluate(n,o,r);let i=a.kind==="self"?void 0:a.value;t.unit==="point"&&a.kind==="vector"&&n.kind==="list"&&(i=i.map((l,f)=>{const h=n.items[f];return h?.kind==="symbol"&&h.value.startsWith("~")&&typeof l=="number"?l+this.frame.center[f]:l}));const c=ge(t,i);return c&&R(`Parameter ':${e}' ${c}`,n),i}fitCamera(e,t){const n=e.position??$.camera.params.position.default;n.every(c=>typeof c=="number")||R("camera :fill needs a :position that does not depend on 'time'",t);const o=e.fov??$.camera.params.fov.default;typeof o!="number"&&R("camera :fill needs a :fov that does not depend on 'time'",t);const r=ae(o),a=2*this.frame.half*r/e.fill,i=Math.hypot(...n);e.position=n.map(c=>c/i*a)}nodeForm(e,t,n,o){const[r,...a]=t.items,i={},c=[],l=[];for(let d=0;d<a.length;d++){const p=a[d];if(p.kind==="keyword"){const b=p.value,g=$t(e,b)??R(be(e,b),p);Object.hasOwn(i,b)&&R(`Duplicate parameter ':${b}'`,p);const x=a[++d];(!x||x.kind==="keyword")&&R(`Expected value for parameter ':${b}'`,p),i[b]=this.param(b,g,x,n,o+1)}else p.kind==="number"||p.kind==="string"?R(`Unexpected ${st(p)} in '${e}'; parameters are written :name value`,p):(c.push(this.node(p,n,o+1)),l.push(p))}const f={type:e,children:c,params:i,cost:1+c.reduce((d,p)=>d+p.cost,0),qualityLevel:void 0,fallback:void 0,errorEstimate:void 0};if(e==="camera"&&i.fill!==void 0&&this.fitCamera(i,r),e==="camera"){const d=i.position??$.camera.params.position.default,p=i.fov??$.camera.params.fov.default;d.every(b=>typeof b=="number")&&typeof p=="number"&&(this.camera={position:d,fov:p})}const h=ve(f);return h&&R(h.message,h.childIndex===void 0?r:Z(l[h.childIndex])),this.track(f,[...Object.values(i),...c],r)}}function sn(s){return s.kind==="list"&&s.items[0]?.kind==="symbol"&&s.items[0].value==="define"}function an(s,e={}){const t=Oe(s),n=new on(e);let o=new Map;const r=[];let a=0;for(;a<t.length;a++){const h=t[a];if(!sn(h))break;const d=n.define(h,o);o=d.env,d.func&&r.push({func:d.func,at:Z(h.items[1])})}const i=t[a]??R("Expected a scene after the definitions",t[t.length-1]),c=n.node(i,o,0),l=t[a+1];l&&R(`Unexpected ${st(l)} after root node`,l),$[c.type].category==="scene-item"&&R(`'${c.type}' cannot be the root`,Z(i));const f=r.find(({func:h})=>!h.used);return f&&R(`Function '${f.func.name}' is never used`,f.at),c}const Mt=.1,gt=[150,0,100],G=1,ye=300,I=ye/G+1,vt=1.5625,rt=130,rn=25,re=-60,cn=new Set(["dark-gray","light-gray"].map(s=>it.indexOf(s))),ln=it.indexOf("brown"),Nt=new Map;function to(s){const e=Nt.get(s);if(e)return e;const t=an(s),n=[];Me(t,un,!1,n);const o=we(t),r=o&&De(o).field;if(!r)throw new Error("The program has no seabed: only timber or nothing at all");const a={...hn(r),beams:n};return a.structure=fn(a.H,a.R)??dn(n,a.bed),Nt.size>24&&Nt.clear(),Nt.set(s,a),a}function hn(s){const e=new Float32Array(I*rt),t=new Float32Array(I*rt),n=[0,0,0];for(let r=0;r<rt;r++)for(let a=0;a<I;a++){n[0]=(a*G-gt[0])*Mt,n[2]=((r-.5)*vt-gt[2])*Mt;let i=rn;for(let c=0;c<200;c++){n[1]=(i-gt[1])*Mt;const l=s.dist(n)/Mt;if(l<.005||(i-=Math.max(l,.01),i<re))break}if(!(i>re)){const[c,l]=[a*G,Math.round((r-.5)*vt)];throw new Error(`No ground under x = ${c}, z = ${l}: the seabed must cover x 0..${ye} and z 0..200 (add a plane)`)}e[r*I+a]=i,t[r*I+a]=cn.has(s.material(n))?1:0}const o=r=>(a,i)=>{const c=Math.min(I-1.001,Math.max(0,a/G)),l=Math.min(rt-1.001,Math.max(0,i/vt+.5)),f=Math.floor(c),h=Math.floor(l),[d,p]=[c-f,l-h],b=h*I+f;return(r[b]*(1-d)+r[b+1]*d)*(1-p)+(r[b+I]*(1-d)+r[b+I+1]*d)*p};return{bed:o(e),rock:o(t),H:e,R:t}}function fn(s,e){const t=(b,g)=>s[b*I+g]>.3,n=(b,g)=>t(b,g)&&e[b*I+g]>.5;let o=0,r=0;for(let b=0;b<rt;b++){let g=I-1;for(let x=0;x<I;x++)if(t(b,x)){g=x;break}e[b*I+g]>.5||(o+=g*G,r++)}if(!r)return;o/=r;let a=1/0,i=-1;for(let b=0;b<rt;b++){let g=0;for(;g<I&&!n(b,g);)g++;let x=g;for(;x<I&&t(b,x);)x++;g<I&&(x-g)*G>=20&&x*G>=o-15&&g*G<a&&(a=g*G,i=b)}if(i<0||o-a<20)return;const c=Math.round((a+.1*(o-a))/G);let l=i,f=i;for(;l>0&&e[(l-1)*I+c]>.5;)l--;for(;f<rt-1&&e[(f+1)*I+c]>.5;)f++;const h=((l+f)/2-.5)*vt;let d=0;for(let b=Math.max(1,l-1);b<=Math.min(rt-1,f+1);b++){const[g,x]=[s[(b-1)*I+c],s[b*I+c]];g>0!=x>0&&(d=Math.max(d,Math.abs(g-x)/vt))}const p=d>1.5;return{kind:"jetty",tipX:a,endX:o,z:h,footprint:((f-l)/2+.6)*vt,reflect:p?{a:1,b:5.5,tan:5}:{a:.6,b:6.6,tan:Math.max(.05,d)},piles:[],deckY:0,halfWidth:0}}const un={o:[gt[0],gt[1],gt[2]],axes:[[1,0,0],[0,1,0],[0,0,1]],s:1/Mt};function tt(s,e){const t=H(s,e);return Array.isArray(t)?t.map(n=>At(n,0)):Pt(t)?At(t,0):t}const Qt=s=>s.type==="material"&&pe(H(s,"color"))===ln;function we(s){if(Qt(s))return null;if(!s.children.length)return s;const e=s.children.map(we).filter(t=>t!==null);return e.some(t=>t.type!=="camera"&&t.type!=="light")?{...s,children:e}:null}function ie(s,e){const t=[0,1,2].map(n=>s.o[n]+s.s*(s.axes[0][n]*e[0]+s.axes[1][n]*e[1]+s.axes[2][n]*e[2]));return{...s,o:t}}function Me(s,e,t,n){const o=t||Qt(s),r=a=>s.children.forEach(i=>Me(i,a,o,n));switch(s.type){case"translate":return r(ie(e,tt(s,"offset")));case"scale":return r({...e,s:e.s*tt(s,"factor")});case"rotate":{const a=nt(tt(s,"axis")),i=tt(s,"angle"),c=[[1,0,0],[0,1,0],[0,0,1]].map(l=>{const f=wt(l,a,i);return[0,1,2].map(h=>e.axes[0][h]*f[0]+e.axes[1][h]*f[1]+e.axes[2][h]*f[2])});return r({...e,axes:c})}case"repeat":{const a=nt(tt(s,"axis")),i=tt(s,"spacing"),c=tt(s,"count");if(!Kt(s,o))return;if(c*s.children.length>2e3)throw new Error("Too many timber parts");for(let l=0;l<c;l++)r(ie(e,a.map(f=>f*i*l)));return}case"box":if(o){if(n.length>=1500)throw new Error("Too many timber parts (at most 1500 boxes)");n.push({c:e.o,h:tt(s,"size").map(a=>a*e.s),axes:e.axes})}return;case"scene":case"union":case"material":case"refine":return r(e);default:if(o)throw new Error(`Timber (brown) can only be boxes that are moved, turned, scaled or repeated, not '${s.type}'`);if(Kt(s,!1))throw new Error(`Put timber (brown) outside '${s.type}'`)}}function Kt(s,e){return e||Qt(s)||s.children.some(t=>Kt(t,!1))}function dn(s,e){const t=[];for(const{c,h:l,axes:f}of s){const h=Math.abs(f[0][1])*l[0]+Math.abs(f[1][1])*l[1]+Math.abs(f[2][1])*l[2];Math.max(Math.abs(f[0][0])*l[0]+Math.abs(f[2][0])*l[2],Math.abs(f[0][2])*l[0]+Math.abs(f[2][2])*l[2])>1.5||c[1]+h<.5||c[1]-h>e(c[0],c[2])+1||c[2]>=0&&c[2]<200&&t.push({x:c[0],z:c[2]})}if(t.length<4)return;const n=t.map(c=>c.x),o=t.map(c=>c.z),[r,a]=[Math.min(...o),Math.max(...o)],i=s.reduce((c,l)=>l.h[0]*l.h[2]>c.h[0]*c.h[2]?l:c);return{kind:"pier",tipX:Math.min(...n),endX:Math.max(...n),z:(r+a)/2,footprint:0,piles:t,deckY:i.c[1],halfWidth:Math.max(i.h[2],(a-r)/2)}}const mn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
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
`,pn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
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
`,bn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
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
`,gn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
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
`,vn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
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
`,xn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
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
`,yn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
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
`,wn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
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
`,Mn=`; Metres. x runs to the beach, y is up (0 = still water), z along the shore.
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
`,O=260,B=200,eo=[{id:"beach",label:"Beach break (gentle)",note:"1:45 sand slope — waves crumble early (spilling), long whitewater ride"},{id:"sandbar",label:"Sandbar + rip channel",note:"bar breaks first, A-frame peaks either side of the rip, reform on the inside"},{id:"reef",label:"Reef peak (A-frame)",note:"steep reef wedge — hollow plunging peak peeling left and right"},{id:"point",label:"Point break",note:"reef edge angled to the swell — long, even right-hand peel"},{id:"slab",label:"Slab",note:"deep water hits a shallow ledge — thick, heaving, ultra-hollow barrel"},{id:"shorebreak",label:"Shorebreak / closeout",note:"steep uniform beach — the whole wave dumps at once (no peel)"},{id:"jetty",label:"Jetty (rock groyne)",note:"angled swell breaks on the bank beside the rocks and partly bounces off them; the other side is sheltered; a rip runs out along the wall",dir:14},{id:"wedge",label:"Wedge (reflecting wall)",note:"angled swell bounces off a smooth wall; where the bounced wave crosses the incoming one they add up into a peak that jacks up beside the wall and dumps on a steep beach",dir:30,height:3.2},{id:"pier",label:"Pier (on piles)",note:"waves pass between the piles; sand banks build on both sides and break first, the scoured channel under the deck stays deeper and drains as a rip"}],no={beach:mn,sandbar:xn,reef:vn,point:gn,slab:wn,shorebreak:yn,jetty:pn,wedge:Mn,pier:bn},T=128,kn=14,kt=9.81;function Zt(s,e){const t=Math.min(9,Math.max(3,.09*e)),n=1/Math.cosh(Math.max(-20,Math.min(20,s/t)));return n*n}const U=B/T;function C(s){return(s+.5)*U}function Ut(s,e){const t=Math.max(e,.02),n=s*s*t/kt;return n/Math.pow(Math.tanh(Math.pow(n,.75)),2/3)/t}function An(s){return Math.min(1.3,.78+1.6*s)}function Pn(s,e){return Math.min(1.2,Math.max(.82,1-.12*s/Math.max(3,e)))}function En(s,e){for(let t=0;t<T;t++){const n=t>0&&!s.dead[t-1]?t-1:t,o=t<T-1&&!s.dead[t+1]?t+1:t,r=o>n?(s.xc[o]-s.xc[n])/((o-n)*U):0;e[t]=Math.max(-2.5,Math.min(2.5,r))}}function Ft(s,e,t){const n=Math.min(1,Math.max(0,(t-s)/(e-s)));return n*n*(3-2*n)}class J{constructor(e){this.bathy=e,this.nx=Math.ceil((O+20-J.X0)/J.DX)+1,this.data=new Float32Array(this.nx*T);for(let t=0;t<T;t++){const n=C(t);for(let o=0;o<this.nx;o++){const r=J.X0+o*J.DX;this.data[t*this.nx+o]=e.bed(Math.max(0,r),n)}}}static X0=-80;static DX=.5;nx;data;bed(e,t){const n=(t-J.X0)/J.DX;let o=Math.floor(n);if(o<0)return this.data[e*this.nx];if(o>=this.nx-1)return this.data[e*this.nx+this.nx-1];const r=n-o;return o+=e*this.nx,this.data[o]*(1-r)+this.data[o+1]*r}}class oo{constructor(e,t,n=7){this.bathy=e,this.swell=t,this.table=new J(e),this.rng=new Ee(n);const o=e.structure;if(o){for(let r=0;r<T;r++)Math.abs(C(r)-o.z)<o.footprint&&(this.onRocks[r]=1);o.footprint>0&&(this.wallSlice=[this.onRocks.indexOf(1)-1,this.onRocks.lastIndexOf(1)+1]);for(const r of o.piles)this.pilesAt[Math.min(T-1,Math.floor(r.z/U))].push(r.x)}}waves=[];table;t=0;nextSpawn=[0];counts=[0];waveCount=0;rng;summaries=[];onsets=[];splashes=[];onRocks=new Uint8Array(T);wallSlice=[-1,-1];pilesAt=Array.from({length:T},()=>[]);tmp=new Float64Array(T);tmp2=new Float64Array(T+1);setBathymetry(e){this.bathy=e,this.table=new J(e)}lead(){let e=this.swell.heightM**2*this.swell.periodS,t=0;return this.swell.others?.forEach((n,o)=>{const r=n.heightM**2*n.periodS;r>e&&(e=r,t=o+1)}),t}latest(){const e=this.lead();for(let t=this.summaries.length-1;t>=0;t--)if(this.summaries[t].train===e)return this.summaries[t];return this.summaries[this.summaries.length-1]}splash(e,t,n){this.splashes.length<600&&this.splashes.push(e,t,n)}setEnvelope(e){if(!this.swell.sets)return 1;const n=e%9;return n<5?.75+.3*Math.sin(Math.PI*(n+.5)/5):.5}blank(e,t,n){const o=()=>new Float64Array(T);return{id:e,train:t,T:n,alive:!0,xc:o(),A:o(),H:o(),st:o(),q:o(),hol:o(),foam:o(),c:o(),Lloc:o(),dead:new Uint8Array(T),onsetT:o().fill(NaN),onsetX:o().fill(NaN),onsetD:o().fill(NaN),onsetH:o().fill(NaN),onsetXi:o().fill(NaN),justLanded:new Uint8Array(T),summarized:!1,reflected:!1,boost:o(),cross:o(),echo:[null,null]}}spawn(e){const t=e?this.swell.others[e-1]:this.swell;if(e&&t.heightM<.05||this.waves.filter(d=>d.alive&&!d.reflected&&d.train===e).length>=kn)return;const n=this.counts[e]++,o=1+.12*(this.rng.next()-.5),r=e?void 0:this.swell.heights,a=r?.length?r[Math.min(n,r.length-1)]:t.heightM*this.setEnvelope(n+4*e)*o,i=t.directionDeg*Math.PI/180,c=Math.tan(i),l=2*Math.PI/t.periodS,f=this.blank(this.waveCount++,e,t.periodS),h=-30-Math.abs(c)*B*.5;for(let d=0;d<T;d++){f.xc[d]=h+(C(d)-B/2)*c;const p=-this.table.bed(d,f.xc[d]),b=Ut(l,p),g=b*p,x=l/b*.5*(1+2*g/Math.sinh(Math.min(2*g,40)));f.A[d]=a*a*x*Math.cos(i),f.H[d]=a}this.waves.push(f)}step(e){this.t+=e;const t=this.swell.others??[];for(let n=0;n<=t.length;n++){const o=n?t[n-1].periodS:this.swell.periodS;n>=this.nextSpawn.length&&(this.nextSpawn.push(this.t+.37*o),this.counts.push(0)),this.t>=this.nextSpawn[n]&&(this.spawn(n),this.nextSpawn[n]=Math.max(this.nextSpawn[n]+o,this.t-o))}this.mixed()&&this.addCross();for(const n of this.waves)n.alive&&this.stepWave(n,e,2*Math.PI/n.T);if(this.bathy.structure?.reflect){for(const n of[...this.waves])n.alive&&!n.reflected&&this.reflect(n,e,2*Math.PI/n.T);this.addBoost(e)}for(const n of this.waves){if(!n.alive)continue;let o=!1;for(let r=0;r<T;r++)n.dead[r]||(o=!0);if(o||(n.alive=!1),!n.summarized){let r=!1,a=0;for(let i=0;i<T;i++)this.onRocks[i]||(Number.isNaN(n.onsetT[i])?!n.dead[i]&&n.xc[i]<O&&(r=!0):a++);(!r||!n.alive)&&(n.summarized=!0,a>0&&this.summaries.push(this.summarize(n)),this.summaries.length>30&&this.summaries.shift())}}for(let n=this.waves.length-1;n>=0;n--)this.waves[n].alive||this.waves.splice(n,1)}reflect(e,t,n){const o=kt*e.T**2/(2*Math.PI),r=this.bathy.structure,{a,b:i,tan:c}=r.reflect;for(const l of[0,1]){const f=l?1:-1,h=this.wallSlice[l];if(h<1||h>T-2||e.dead[h])continue;const d=e.xc[h];if(d<r.tipX||d>r.endX)continue;const p=(e.xc[h+3*f]-e.xc[h])/(3*U);if(!(p>.02)||e.dead[h+3*f])continue;const b=Math.sqrt(1+p*p);let g=e.echo[l];if(!g){g=e.echo[l]=this.blank(e.id,e.train,e.T),g.reflected=!0,g.summarized=!0;for(let k=0;k<T;k++){const P=(k-h)*f;P<0?g.dead[k]=1:g.xc[k]=d-p*P*U}this.waves.push(g)}if(g.dead[h])continue;const x=e.H[h],m=this.groupSpeed(n,-this.table.bed(h,d)),y=e.st[h]>=1,v=y?x*x*m/b:e.A[h],E=e.c[h]*p/b*v,A=c/Math.sqrt(Math.max(x,.1)/o),u=a*A*A/(A*A+i)*(y?.6:1),M=t/U;y||(e.A[h]=Math.max(0,v-M*E)),g.st[h]<1&&(g.A[h]+=M*u*u*E),g.xc[h]=d,Math.floor(this.t/.12)!==Math.floor((this.t-t)/.12)&&x>.5&&this.splash(d,C(h-f),x*Math.min(.7,.25+p))}}addBoost(e){for(const t of this.waves)if(!(!t.alive||t.reflected)){t.boost.fill(0);for(const n of this.waves)if(!(!n.alive||!n.reflected))for(let o=0;o<T;o++){if(t.dead[o]||n.dead[o]||n.H[o]<.02)continue;const r=Zt(t.xc[o]-n.xc[o],n.Lloc[o]);r<.01||(t.boost[o]+=n.H[o]*r,t.st[o]>=1.5&&(n.A[o]*=1-Math.min(1,1.2*r*e),n.st[o]>=1&&(n.H[o]*=1-Math.min(1,.6*r*e))))}}}mixed(){for(const e of this.waves)if(e.train!==this.waves[0].train)return!0;return!1}addCross(){for(const e of this.waves)if(e.cross.fill(0),!e.reflected){for(const t of this.waves)if(!(t.train===e.train||t.reflected||!t.alive))for(let n=0;n<T;n++){if(e.dead[n]||t.dead[n])continue;const o=t.Lloc[n]||60,r=e.xc[n]-t.xc[n],a=r<0?Math.min(.42*o,70):.25*o;if(Math.abs(r)>=a)continue;const i=.5*(1+Math.cos(Math.PI*r/a));e.cross[n]=Math.max(e.cross[n],t.H[n]*i)}}}groupSpeed(e,t){const n=Ut(e,t),o=n*Math.max(t,.02);return e/n*.5*(1+2*o/Math.sinh(Math.min(2*o,40)))}stepWave(e,t,n){const{xc:o,A:r,H:a,st:i,hol:c,foam:l,c:f,dead:h}=e,d=e.T,p=kt*d*d/(2*Math.PI),b=this.swell.wind?.x??0,g=1-.3*Math.tanh(b/9),x=this.tmp;En(e,x);const m=this.bathy.structure;for(let u=0;u<T;u++){if(e.justLanded[u]=0,h[u])continue;const M=o[u],w=-this.table.bed(u,M);if(w<.05||M>O+5){this.onRocks[u]&&a[u]>.3&&this.splash(M,C(u),a[u]),h[u]=1,a[u]=0;continue}const k=Ut(n,w),P=k*w,S=n/k,z=S*.5*(1+2*P/Math.sinh(Math.min(2*P,40))),F=Math.sqrt(1+x[u]*x[u]);e.Lloc[u]=S*d;const j=Math.max(2,.25*S*d),q=Math.max(0,(-this.table.bed(u,M-j)-w)/j),V=An(q)*Pn(b,S);if(i[u]<1){a[u]=Math.sqrt(Math.max(0,r[u])/(z/F));const W=q/Math.sqrt(Math.max(a[u],.05)/p)*g;c[u]=Ft(.3,1.1,W),e.reflected&&(c[u]=0);const Rt=a[u]+e.boost[u]+e.cross[u],yt=Rt/(V*w);e.q[u]=Ft(.5,1,yt);const Pe=Math.max(u>0?i[u-1]:0,u<T-1?i[u+1]:0);a[u]>.12&&(yt>=1||Pe>=1.15&&yt>=.93)&&(i[u]=1,e.onsetT[u]=this.t,e.onsetX[u]=M,e.onsetD[u]=w,e.onsetH[u]=Rt,e.onsetXi[u]=W,e.reflected||this.onsets.push(M,C(u),c[u]))}else if(i[u]<2.6){const W=c[u],Rt=(1+1.5*W)*2*Math.sqrt(Math.max(a[u],.2)/kt),yt=i[u];i[u]+=t/Rt,yt<2&&i[u]>=2&&(e.justLanded[u]=1),i[u]>2&&(a[u]+=(Math.min(a[u],.6*w)-a[u])*Math.min(1,t/.9)),l[u]=Math.max(l[u],W<.5?Ft(1,1.5,i[u]):Ft(1.85,2.15,i[u]))}else{const W=.55*w;a[u]>W&&(a[u]+=(W-a[u])*Math.min(1,t/1.2)),a[u]*=1-.015*t,a[u]<.32*w?(l[u]-=t/3.5,l[u]<=.15&&(l[u]=0,i[u]=0,r[u]=a[u]*a[u]*(z/F),e.q[u]=0)):l[u]=Math.min(1,l[u]+t),a[u]<.06&&(h[u]=1,a[u]=0)}const xt=Math.sqrt(kt*(w+.5*a[u]));if(f[u]=Math.min(Math.max(S,xt),S*1.35+.5),o[u]+=f[u]*F*t,m?.kind==="pier"){if(a[u]>.5)for(const W of this.pilesAt[u])M<W&&o[u]>=W&&this.splash(W,C(u),a[u]*.45);Math.abs(C(u)-m.z)<5&&M>m.tipX&&(r[u]*=1-.0015*f[u]*t)}}const y=this.tmp2,v=u=>{const M=x[u];return-f[u]*M/Math.sqrt(1+M*M)},E=u=>h[u]===1||i[u]>=1;for(let u=0;u<=T;u++){const M=u-1,w=u;if(M<0||w>=T){const P=M<0?w:M;y[u]=E(P)?0:v(P)*r[P];continue}if(E(M)||E(w)||this.wallSlice[0]>=0&&this.onRocks[M]!==this.onRocks[w]&&m.tipX<Math.max(o[M],o[w])){y[u]=0;continue}const k=.5*(v(M)+v(w));y[u]=k*(k>0?r[M]:r[w])}const A=t/U;for(let u=0;u<T;u++)E(u)||(r[u]=Math.max(0,r[u]-A*(y[u+1]-y[u])));if(m?.kind==="jetty"){y.fill(0);for(let u=1;u<T;u++){if(E(u-1)||E(u)||Math.max(o[u-1],o[u])<m.tipX)continue;const M=.05*f[u]*e.Lloc[u];y[u]=Math.min(.24,M*t/(U*U))*(r[u]-r[u-1])}for(let u=0;u<T;u++)E(u)||(r[u]=Math.max(0,r[u]+y[u+1]-y[u]))}for(let u=1;u<T-1;u++){const M=h[u-1]?o[u]:o[u-1],w=h[u+1]?o[u]:o[u+1];x[u]=M+w-2*o[u]}for(let u=1;u<T-1;u++)h[u]||(o[u]+=.08*x[u])}liveSummary(){const e=this.lead();for(let t=this.waves.length-1;t>=0;t--){const n=this.waves[t];if(!(!n.alive||n.reflected||n.train!==e)){for(let o=0;o<T;o++)if(!Number.isNaN(n.onsetT[o])&&!this.onRocks[o])return this.summarize(n)}}return null}activeCurl(){const e=this.bathy.structure,t=e?.reflect?.a===1?e:null,n=this.lead();for(let o=this.waves.length-1;o>=0;o--){const r=this.waves[o];if(!r.alive||r.reflected||r.train!==n)continue;let a=1/0,i=-1;for(let g=0;g<T;g++){const x=r.onsetT[g];!Number.isNaN(x)&&x<a&&!this.onRocks[g]&&(a=x,i=g)}if(i<0)continue;this.bathy.structure?.reflect&&(i=this.highestOnset(r));let c=-1,l=-1/0;for(let g=0;g<T;g++){const x=r.st[g];if(r.dead[g]||this.onRocks[g]||x<1.3||x>2||t&&(C(g)<t.z||C(g)>t.z+50))continue;const y=Math.abs(g-i)*(this.bathy.structure?.reflect?-1:1)+(r.H[g]+r.boost[g])*2+(g>i?.5:0);y>l&&(l=y,c=g)}if(c<0)continue;let f=c,h=c;for(;f>0&&c-f<3&&!r.dead[f-1]&&!this.onRocks[f-1];)f--;for(;h<T-1&&h-c<3&&!r.dead[h+1]&&!this.onRocks[h+1];)h++;const d=(r.xc[h]-r.xc[f])/(Math.max(1,h-f)*U),p=this.bathy.structure,b=p?.reflect?C(c)>p.z?1:-1:c>=i?1:-1;return{x:r.xc[c],z:C(c),H:r.H[c]+r.boost[c],dir:b,slope:d}}return null}highestOnset(e){let t=0,n=-1;for(let o=0;o<T;o++)!this.onRocks[o]&&e.onsetH[o]>n&&(n=e.onsetH[o],t=o);return t}summarize(e){let t=0,n=0,o=0,r=0,a=0,i=0,c=1/0,l=0;for(let v=0;v<T;v++)Number.isNaN(e.onsetT[v])||this.onRocks[v]||(t++,n+=e.onsetX[v],o+=e.onsetD[v],r=Math.max(r,e.onsetH[v]),a+=e.onsetXi[v],i+=e.hol[v],e.onsetT[v]<c&&(c=e.onsetT[v],l=v));const f=!!this.bathy.structure?.reflect;f&&(l=this.highestOnset(e));const h=3,d=[],p=[];for(let v=h;v<T-h;v++){const E=e.onsetT[v-h],A=e.onsetT[v+h];if(Number.isNaN(E)||Number.isNaN(A)||Number.isNaN(e.onsetT[v])||f&&Math.abs(v-l)>24||this.onRocks[v-h]||this.onRocks[v]||this.onRocks[v+h])continue;const u=A-E,M=Math.abs(u)<1e-9?1/0:2*h*U/Math.abs(u),w=Math.max(.5,e.c[v]),k=Number.isFinite(M)?Math.atan(w/M)*180/Math.PI:0;(u>=0?p:d).push([M,k])}const b=(v,E)=>{if(v.length<4)return NaN;const A=v.map(u=>u[E]).sort((u,M)=>u-M);return A[A.length>>1]},g=b(d,0),x=b(d,1),m=b(p,0),y=b(p,1);return{id:e.id,train:e.train,breakX:n/t,breakDepth:o/t,breakHeight:r,xi:a/t,hollow:i/t,peelLeft:g,peelRight:m,angleLeft:x,angleRight:y,brokenFraction:t/T,peakSlice:l,peakX:e.onsetX[l]}}}function so(s){return s<.25?"spilling":s<.6?"plunging (soft)":s<.9?"plunging":"plunging — hollow barrel"}function ao(s){return Number.isNaN(s)?"—":s<15?"closeout":s<30?"fast / racy":s<50?"makeable, fast":s<70?"ideal peel":"slow, mushy shoulder"}const X=1.6,te=[[0,1],[.1,.976],[.2,.905],[.3,.794],[.4,.655],[.5,.5],[.6,.345],[.7,.206],[.8,.095],[.9,.024],[1,0],[1.18,0],[1.38,0],[X,0]],Rn=[[0,1],[.14,.99],[.26,.94],[.34,.84],[.38,.71],[.4,.57],[.42,.44],[.46,.31],[.52,.2],[.61,.11],[.73,.05],[.9,.015],[1.15,0],[X,0]],Tn=[[0,1],[.2,1.03],[.38,1],[.52,.88],[.57,.73],[.5,.7],[.4,.66],[.33,.54],[.31,.39],[.34,.25],[.42,.13],[.58,.05],[.9,.01],[X,0]],Ln=[[0,1],[.3,1.04],[.62,.97],[.88,.76],[1,.44],[.9,.46],[.76,.69],[.52,.8],[.28,.72],[.12,.54],[.09,.31],[.18,.12],[.42,.03],[X,0]],Sn=[[0,1],[.34,1.02],[.72,.92],[1.02,.64],[1.16,.16],[1.06,.22],[.92,.52],[.64,.68],[.36,.63],[.16,.47],[.1,.27],[.2,.1],[.46,.03],[X,0]],Jt=[[0,1],[.16,.97],[.3,.88],[.42,.72],[.5,.54],[.52,.42],[.5,.36],[.53,.3],[.58,.22],[.66,.14],[.77,.07],[.92,.03],[1.15,.005],[X,0]],Nn=[[0,1],[.14,.99],[.27,.93],[.37,.83],[.44,.71],[.5,.58],[.56,.46],[.63,.34],[.71,.23],[.8,.13],[.9,.06],[1.02,.02],[1.2,0],[X,0]],Fn=[[0,1],[.13,1],[.24,.96],[.32,.88],[.36,.8],[.34,.75],[.37,.67],[.44,.56],[.52,.44],[.62,.31],[.74,.18],[.88,.08],[1.08,.02],[X,0]],zn=[[0,1],[.14,.99],[.27,.93],[.37,.83],[.42,.72],[.41,.64],[.44,.55],[.5,.45],[.58,.34],[.67,.23],[.78,.13],[.9,.06],[1.1,.01],[X,0]],Q=te.length,ke={stages:[0,1,1.35,1.7,2,2.6],keys:[te,Rn,Tn,Ln,Sn,Jt]},Ae={stages:[0,1,1.35,1.7,2,2.6],keys:[te,Nn,Fn,zn,Jt,Jt]};for(const s of[ke,Ae])for(const e of s.keys)if(e.length!==Q)throw new Error("profile key length mismatch");function In(s){const e=s<0?0:s>1?1:s;return e*e*(3-2*e)}function ce(s,e,t){const{stages:n,keys:o}=s;let r=0;for(;r<n.length-2&&e>n[r+1];)r++;const a=n[r+1]-n[r],i=In((e-n[r])/a),c=o[r],l=o[r+1];for(let f=0;f<Q;f++)t[2*f]=c[f][0]+(l[f][0]-c[f][0])*i,t[2*f+1]=c[f][1]+(l[f][1]-c[f][1])*i}const le=new Float64Array(2*Q),Xt=new Float64Array(2*Q);function he(s,e,t){ce(ke,s,le),ce(Ae,s,Xt);const n=e<0?0:e>1?1:e;for(let o=0;o<2*Q;o++)t[o]=Xt[o]+(le[o]-Xt[o])*n;return t}function fe(s,e,t){const n=Q;let o=Math.floor(e);o<0&&(o=0),o>n-2&&(o=n-2);const r=e-o,a=o>0?o-1:0,i=o+2<n?o+2:n-1,c=r*r,l=c*r;for(let f=0;f<2;f++){const h=s[2*a+f],d=s[2*o+f],p=s[2*(o+1)+f],b=s[2*i+f];t[f]=.5*(2*d+(-h+p)*r+(2*h-5*d+4*p-b)*c+(-h+3*d-3*p+b)*l)}}function Vn(s){return s<=.5||s>=7?0:s<1.5?s-.5:s>6?7-s:1}function ue(s,e){const t=.5*(1+Math.cos(Math.PI*s));return Math.pow(t,e)}const D=-10,_=.34,L=Math.ceil((O+10-D)/_)+1,N=9;function Y(s,e,t){const n=Math.min(1,Math.max(0,(t-s)/(e-s)));return n*n*(3-2*n)}class pt{static DX=1;nx=Math.ceil(O/pt.DX)+1;v=new Float32Array(this.nx*T);decay(e){const t=Math.exp(-e/9);for(let n=0;n<this.v.length;n++)this.v[n]*=t}deposit(e,t,n,o){const r=Math.max(0,Math.floor(t/pt.DX)),a=Math.min(this.nx-1,Math.ceil(n/pt.DX)),i=e*this.nx;for(let c=r;c<=a;c++){const l=Math.sin(c*12.9898+e*78.233)*43758.5453,f=.55+.45*(l-Math.floor(l)),h=o*f;this.v[i+c]<h&&(this.v[i+c]=h)}}sample(e,t){const n=t/pt.DX,o=Math.floor(n);if(o<0||o>=this.nx-1)return 0;const r=n-o,a=e*this.nx;return this.v[a+o]*(1-r)+this.v[a+o+1]*r}}const et=40;class ro{data=new Float32Array(T*L*N);foam=new pt;ctrl=new Float64Array(2*Q);res=[0,0];geoms=[];rngState=1234567;acc=new Float32Array(L);sum=new Float32Array(L);owner=new Int8Array(L);tab=new Float32Array(et+1);rand(){return this.rngState=this.rngState*1664525+1013904223>>>0,this.rngState/4294967296}geom(e,t){if(e.dead[t]||e.reflected)return null;const n=e.H[t]+e.boost[t]*(e.st[t]<2?1:Math.max(.35,1-1.1*(e.st[t]-2)));if(n<.02)return null;const o=e.st[t],r=e.hol[t],a=Math.max(8,e.Lloc[t]),i=Math.min(.42*a,70),c=n*(2.3-1.05*r),l=n*1.9;let f,h;if(o<1){const g=e.q[t];h=.97*g;const x=.25*a;f=x+(c-x)*Math.pow(g,1.6)}else if(o<2)h=o,f=c*(1+.18*r*(o-1));else{h=o;const g=Y(2,2.6,o);f=c*(1+.18*r)*(1-g)+l*g}const d=X*f,p=Math.max(d,Math.min(4+4.5*n,.3*a)),b=Math.min(12,.2*a);return{xc:e.xc[t],H:n,Lb:i,Lf:f,Ws:p,B:b,stage:h,hol:r,foam:e.foam[t],wave:e,hump:!1}}pickFronts(e){const t=r=>(r.stage>=1&&r.stage<2.6?3:r.stage>=2.6?2:1)+Math.min(.9,.3*r.H),n=[...e].sort((r,a)=>t(a)-t(r)),o=[];for(const r of n)r.hump=o.some(a=>r.xc<a.xc+a.Ws+a.B&&a.xc<r.xc+r.Ws+r.B),r.hump||o.push(r)}addSwells(e,t){const{data:n,acc:o,sum:r,owner:a,tab:i,ctrl:c,res:l}=this;r.fill(0);const f=new Set(e.map(h=>h.wave.train));for(const h of f){o.fill(0);for(const d of e){if(d.wave.train!==h)continue;he(d.stage,d.hol,c),i.fill(0);for(let v=0;v<=2*et;v++){fe(c,v/(2*et)*(Q-1),l);const E=Math.min(et,Math.max(0,Math.round(l[0]/X*et)));i[E]=Math.max(i[E],l[1])}for(let v=1;v<et;v++)i[v]===0&&(i[v]=Math.min(i[v-1],i[v+1]||i[v-1]));const p=X*d.Lf,b=1+.9*Math.min(1,d.stage),g=Y(1.9,2.15,d.stage)*d.foam,x=(1-d.hol)*Y(1,1.4,d.stage),m=Math.max(0,Math.floor((d.xc-d.Lb-8-D)/_)),y=Math.min(L-1,Math.ceil((d.xc+p+10-D)/_));for(let v=m;v<=y;v++){if(a[v]===h)continue;const E=t+v*N,A=n[E]-d.xc;if(A<-d.Lb||A>p)continue;let u;if(A<=0)u=ue(A/d.Lb,b);else{const M=A/p*et,w=Math.min(et-1,Math.floor(M));u=i[w]+(i[w+1]-i[w])*(M-w);const k=Math.max(g*(1-A/p),x*Math.max(0,1-A/d.Lf));k>n[E+6]&&(n[E+6]=k)}d.H*u>o[v]&&(o[v]=d.H*u)}}for(let d=0;d<L;d++)r[d]+=o[d]}for(let h=0;h<L;h++)n[t+h*N+1]=(a[h]>=0?n[t+h*N+1]:0)+r[h]}build(e,t,n){const o=this.data,r=this.foam;r.decay(t);const a=this.res,i=this.ctrl,c=e.mixed(),l=e.swell.wind;for(let h=0;h<T;h++){const d=C(h),p=h*L*N;for(let m=0;m<L;m++){const y=p+m*N;o[y]=D+m*_,o[y+1]=0,o[y+2]=d,o[y+6]=0,o[y+7]=0}const b=this.geoms;b.length=0;for(const m of e.waves){if(!m.alive)continue;const y=this.geom(m,h);y&&b.push(y)}c&&(this.owner.fill(-1),this.pickFronts(b));for(const m of b){const y=1+.9*Math.min(1,m.stage),v=Math.max(0,Math.floor((m.xc-m.Lb-D)/_)),E=Math.min(L-1,Math.ceil((m.xc-D)/_)),A=m.stage>=1.9?m.foam:0;for(let u=v;u<=E;u++){const M=D+u*_-m.xc;if(M<-m.Lb||M>0)continue;const w=m.H*ue(M/m.Lb,y),k=p+u*N;w>o[k+1]&&(o[k+1]=w);const P=A*Y(-.45*m.Lb,-.02*m.Lb,M);P>o[k+6]&&(o[k+6]=P)}}for(const m of b){he(m.stage,m.hol,i);const y=Math.max(0,Math.ceil((m.xc-D)/_)),v=Math.min(L-1,Math.floor((m.xc+m.Ws+m.B-D)/_)),E=X*m.Lf,A=m.stage,u=m.hol*Y(1.05,1.35,A)*(1-Y(2.05,2.5,A)),M=(1-m.hol)*Y(1,1.4,A),w=Y(1.9,2.15,A),k=m.hol*Y(1.55,2,A);for(let P=y;P<=v&&!m.hump;P++){const S=D+P*_-m.xc,z=p+P*N;if(S<=m.Ws){c&&(this.owner[P]=m.wave.train);const F=S/m.Ws*(Q-1);fe(i,F,a),o[z]=m.xc+m.Lf*a[0],o[z+1]=m.H*a[1];const j=Vn(F),q=F>6.5&&F<12?Math.min(1,(F-6.5)*1.5)*Math.min(1,(12-F)*.8):0;o[z+7]=j>0?u*j:-u*q;let V=0;F<7&&(V=Math.max(V,M*(1-F/7))),V=Math.max(V,k*j*Y(2,4.5,F)*.9),V=Math.max(V,w*m.foam*(F<11?1:(13-F)/2)),A<1&&m.wave.q[h]>.85&&(V=Math.max(V,.25*(m.wave.q[h]-.85)/.15*(F<3?1:0))),V>o[z+6]&&(o[z+6]=V)}else{const F=Y(m.Ws,m.Ws+m.B,S),j=m.xc+E,q=m.xc+m.Ws,V=(j-q)*(1-F);o[z]=D+P*_+V}}if(A>=1.95&&m.foam>.1?r.deposit(h,m.xc-4,m.xc+E*.8,m.foam*.85):A>=1.2&&m.hol<.5&&r.deposit(h,m.xc-1,m.xc+E*.5,.6*M),n){const P=m.wave.c[h];if(m.wave.justLanded[h]&&m.hol>.4){const S=m.xc+m.Lf*1.1,z=Math.round(10+14*m.H*m.hol);for(let F=0;F<z;F++)n.emit(S+(this.rand()-.5)*1.2,.2*m.H,d+(this.rand()-.5)*U,P*(.5+.6*this.rand()),(2.5+4.5*this.rand())*Math.sqrt(m.H),(this.rand()-.5)*2,1)}l&&l.x<-3&&A>.8&&A<2.4&&m.H>.7&&this.rand()<-l.x*t*.8&&n.emit(m.xc+.1*m.Lf,m.H*1.02,d+(this.rand()-.5)*U,P*.5+l.x*.4,1.2+this.rand()*1.6,l.z*.4,1),A>1.7&&A<2&&m.hol>.5&&this.rand()<.35&&n.emit(m.xc+m.Lf*.9,m.H*.75,d+(this.rand()-.5)*U,P*.9,1+this.rand()*1.5,0,1),A>=2&&m.foam>.4&&this.rand()<.5*m.foam*t*30&&n.emit(m.xc+m.Lf*.45,m.H*.55,d+(this.rand()-.5)*U,P*.8,.8+1.5*this.rand()*Math.sqrt(m.H),this.rand()-.5,1)}}c&&this.addSwells(b,p);for(const m of e.waves){if(!m.alive||!m.reflected||m.dead[h]||m.H[h]<.02)continue;let y=1;for(const u of b)y=Math.min(y,1-Zt(u.xc-m.xc[h],m.Lloc[h]));const v=m.st[h]>=1.2?m.foam[h]:0,E=Math.max(0,Math.floor((m.xc[h]-32-D)/_)),A=Math.min(L-1,Math.ceil((m.xc[h]+32-D)/_));for(let u=E;u<=A;u++){const M=p+u*N,w=Zt(o[M]-m.xc[h],m.Lloc[h])*y;o[M+1]+=m.H[h]*w;const k=v*Y(.5,.9,w);k>o[M+6]&&(o[M+6]=k)}v>.2&&r.deposit(h,m.xc[h]-2,m.xc[h]+1,.6*v)}if(l){const m=Math.hypot(l.x,l.z),y=.008*Math.max(0,m-2)*(l.x<0?1-.8*-l.x/m:1);if(y>.002){const v=Math.min(.09,y),[E,A]=[l.x/m,l.z/m],u=e.t;for(let M=0;M<L;M++){const w=p+M*N,k=o[w],P=(k*E+d*A)*.95-u*3,S=(k*(E-.6*A)+d*(A+.6*E))*.62-u*2.3;o[w+1]+=v*(Math.sin(P+.8*Math.sin(d*.31))+.8*Math.sin(S+1.3))}}}const g=Math.min(1,d/14,(B-d)/14);if(g<1){const m=g*g*(3-2*g);for(let y=0;y<L;y++){const v=p+y*N;o[v+1]*=m,o[v]=D+y*_+(o[v]-(D+y*_))*m,o[v+7]*=m}}const x=e.t;for(let m=0;m<L;m++){const y=p+m*N,v=o[y+6];if(v>.2&&o[y+1]>.05){const E=o[y],A=Math.sin(E*1.31+x*3.1+d*.37)*Math.sin(d*1.73-x*2.3+E*.21)+.5*Math.sin(E*2.9-x*4.7)*Math.sin(d*3.1+x*3.9);o[y+1]+=(v-.2)*.22*(.6+A)*Math.min(1,o[y+1])}}for(let m=0;m<L;m++){const y=p+m*N,v=r.sample(h,o[y]);v>o[y+6]&&(o[y+6]=v),o[y+8]=o[y+1]-e.table.bed(h,o[y])}}const f=e.splashes;if(n)for(let h=0;h<f.length;h+=3){const d=f[h+2],p=Math.round(6+22*d);for(let b=0;b<p;b++)n.emit(f[h]+(this.rand()-.7)*2*d,.3*d,f[h+1]+(this.rand()-.5)*2.5,(this.rand()-.75)*3,(3+5.5*this.rand())*Math.sqrt(d),(this.rand()-.5)*3,1)}f.length=0,this.computeNormals()}computeNormals(){const e=this.data;for(let t=0;t<T;t++){const n=t>0?t-1:t,o=t<T-1?t+1:t;for(let r=0;r<L;r++){const a=r>0?r-1:r,i=r<L-1?r+1:r,c=(t*L+a)*N,l=(t*L+i)*N,f=(n*L+r)*N,h=(o*L+r)*N,d=e[l]-e[c],p=e[l+1]-e[c+1],b=e[l+2]-e[c+2],g=e[h]-e[f],x=e[h+1]-e[f+1],m=e[h+2]-e[f+2];let y=x*b-m*p,v=m*d-g*b,E=g*p-x*d;const A=1/(Math.sqrt(y*y+v*v+E*E)||1);y*=A,v*=A,E*=A;const u=(t*L+r)*N;e[u+3]=y,e[u+4]=v,e[u+5]=E}}}slicePolyline(e,t){t.length=0;const n=this.data;for(let o=0;o<L;o++){const r=(e*L+o)*N;t.push(n[r],n[r+1])}return t}}function Cn(s,e,t,n){const o=1/Math.tan(s/2),r=new Float32Array(16);return r[0]=o/e,r[5]=o,r[10]=(n+t)/(t-n),r[11]=-1,r[14]=2*n*t/(t-n),r}function $n(s,e,t){const n=s[0]-e[0],o=s[1]-e[1],r=s[2]-e[2];let a=Math.hypot(n,o,r)||1;const i=[n/a,o/a,r/a];let c=[t[1]*i[2]-t[2]*i[1],t[2]*i[0]-t[0]*i[2],t[0]*i[1]-t[1]*i[0]];a=Math.hypot(c[0],c[1],c[2])||1,c=[c[0]/a,c[1]/a,c[2]/a];const l=[i[1]*c[2]-i[2]*c[1],i[2]*c[0]-i[0]*c[2],i[0]*c[1]-i[1]*c[0]],f=new Float32Array(16);return f[0]=c[0],f[4]=c[1],f[8]=c[2],f[1]=l[0],f[5]=l[1],f[9]=l[2],f[2]=i[0],f[6]=i[1],f[10]=i[2],f[12]=-(c[0]*s[0]+c[1]*s[1]+c[2]*s[2]),f[13]=-(l[0]*s[0]+l[1]*s[1]+l[2]*s[2]),f[14]=-(i[0]*s[0]+i[1]*s[1]+i[2]*s[2]),f[15]=1,f}function Dn(s,e){const t=new Float32Array(16);for(let n=0;n<4;n++)for(let o=0;o<4;o++){let r=0;for(let a=0;a<4;a++)r+=s[a*4+o]*e[n*4+a];t[n*4+o]=r}return t}const Dt=`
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
`,_n=`#version 300 es
in vec2 aPos; out vec2 vNdc;
void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.9999, 1.0); }`,Bn=`#version 300 es
precision highp float;
${Dt}
uniform mat4 uInvVP;
in vec2 vNdc; out vec4 o;
void main() {
  vec4 p = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(p.xyz / p.w - uCam);
  o = vec4(tonemap(skyCol(d)), 1.0);
}`,On=`#version 300 es
in vec3 aPos; in vec3 aNrm; in float aRock;
uniform mat4 uVP;
out vec3 vP; out vec3 vN; out float vRock;
void main() { vP = aPos; vN = aNrm; vRock = aRock; gl_Position = uVP * vec4(aPos, 1.0); }`,Un=`#version 300 es
precision highp float;
${Dt}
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
}`,Xn=`#version 300 es
in vec3 aPos; in vec3 aNrm; in vec3 aAttr;
uniform mat4 uVP;
out vec3 vP; out vec3 vN; out vec3 vA;
void main() { vP = aPos; vN = aNrm; vA = aAttr; gl_Position = uVP * vec4(aPos, 1.0); }`,Wn=`#version 300 es
precision highp float;
${Dt}
uniform sampler2D uBreak;
uniform float uBreakOn;
uniform float uXray;
uniform vec2 uDomain;
uniform vec2 uWind;   // where the wind blows to (unit)
uniform vec2 uChop;   // ripple steepness, whitecaps 0..1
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
  N = normalize(N + vec3(-g.x, 0.0, -g.y) * uChop.x * (1.0 - foam));
  if (uChop.x > 0.061) {
    // Wind ripples: crests across the wind, broken up so that they do not line up.
    float al = dot(q, uWind); float ac = dot(q, vec2(-uWind.y, uWind.x));
    float w1 = cos(al * 3.1 - t * 4.2 + 2.0 * noise(vec2(ac * 0.5, al * 0.2)) * 3.0);
    float w2 = cos(al * 5.7 - t * 5.9 + 3.0 * noise(vec2(ac * 0.9, al * 0.4)) * 3.0);
    N = normalize(N - vec3(uWind.x, 0.0, uWind.y) * (w1 + 0.7 * w2) * (uChop.x - 0.06) * (1.0 - foam));
  }
  if (uChop.y > 0.0) {
    // Whitecaps drift with the wind.
    vec2 d1 = q - uWind * t * 1.4;
    float cap = noise(d1 * vec2(0.33, 0.33)) * 0.6 + noise(d1 * 1.1 + 5.0) * 0.4;
    foam = max(foam, uChop.y * smoothstep(0.70, 0.82, cap) * 0.75);
  }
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
}`,Yn=`#version 300 es
in vec2 aXY; uniform mat4 uVP; uniform float uZ; out vec2 vXY;
void main() { vXY = aXY; gl_Position = uVP * vec4(aXY.x, aXY.y, uZ, 1.0); }`,jn=`#version 300 es
precision highp float;
${Dt}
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
}`,qn=`#version 300 es
in vec3 aPos; in vec4 aCol; uniform mat4 uVP; out vec4 vCol;
void main() { vCol = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`,Hn=`#version 300 es
precision highp float;
in vec4 vCol; out vec4 o;
void main() { o = vec4(vCol.rgb * vCol.a, vCol.a); }`,Gn=`#version 300 es
in vec4 aP; uniform mat4 uVP; uniform float uScale; out float vA;
void main() {
  vec4 p = uVP * vec4(aP.xyz, 1.0);
  gl_Position = p;
  gl_PointSize = clamp(uScale * 0.35 / p.w, 1.5, 40.0);
  vA = aP.w;
}`,Kn=`#version 300 es
precision highp float;
uniform float uCut; in float vA; out vec4 o;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d) * 4.0;
  if (r > 1.0) discard;
  float a = (1.0 - r) * vA * 0.75;
  o = vec4(vec3(0.95, 0.98, 1.0) * a, a);
}`;function mt(s,e,t){const n=(r,a)=>{const i=s.createShader(r);if(s.shaderSource(i,a),s.compileShader(i),!s.getShaderParameter(i,s.COMPILE_STATUS))throw new Error(s.getShaderInfoLog(i)??"shader");return i},o=s.createProgram();if(s.attachShader(o,n(s.VERTEX_SHADER,e)),s.attachShader(o,n(s.FRAGMENT_SHADER,t)),s.linkProgram(o),!s.getProgramParameter(o,s.LINK_STATUS))throw new Error(s.getProgramInfoLog(o)??"link");return o}class at{static MAX=6e3;p=new Float32Array(at.MAX*4);v=new Float32Array(at.MAX*3);life=new Float32Array(at.MAX);maxLife=new Float32Array(at.MAX);wind={x:0,z:0};count=0;cursor=0;emit(e,t,n,o,r,a,i){for(let c=0;c<i;c++){const l=this.cursor;this.cursor=(this.cursor+1)%at.MAX,this.count<at.MAX&&this.count++,this.p[4*l]=e,this.p[4*l+1]=t,this.p[4*l+2]=n,this.p[4*l+3]=1,this.v[3*l]=o,this.v[3*l+1]=r,this.v[3*l+2]=a;const f=.8+Math.random()*1.2;this.life[l]=f,this.maxLife[l]=f}}step(e){const t=Math.exp(-e*1.2);for(let n=0;n<this.count;n++){if(this.life[n]<=0){this.p[4*n+3]=0;continue}this.life[n]-=e,this.v[3*n]=this.wind.x+(this.v[3*n]-this.wind.x)*t,this.v[3*n+2]=this.wind.z+(this.v[3*n+2]-this.wind.z)*t,this.v[3*n+1]=this.v[3*n+1]*t-9.81*e*.7,this.p[4*n]+=this.v[3*n]*e,this.p[4*n+1]+=this.v[3*n+1]*e,this.p[4*n+2]+=this.v[3*n+2]*e,this.p[4*n+1]<-.2&&(this.life[n]=0),this.p[4*n+3]=Math.max(0,this.life[n]/this.maxLife[n])}}}class io{constructor(e){this.canvas=e;const t=e.getContext("webgl2",{antialias:!0,stencil:!0,premultipliedAlpha:!1});if(!t)throw new Error("WebGL2 not available");this.gl=t,this.skyProg=mt(t,_n,Bn),this.bedProg=mt(t,On,Un),this.waterProg=mt(t,Xn,Wn),this.capProg=mt(t,Yn,jn),this.sprayProg=mt(t,Gn,Kn),this.ovlProg=mt(t,qn,Hn),this.ovlVao=t.createVertexArray(),t.bindVertexArray(this.ovlVao),this.ovlVbo=t.createBuffer(),t.bindBuffer(t.ARRAY_BUFFER,this.ovlVbo);{const h=t.getAttribLocation(this.ovlProg,"aPos"),d=t.getAttribLocation(this.ovlProg,"aCol");t.enableVertexAttribArray(h),t.vertexAttribPointer(h,3,t.FLOAT,!1,28,0),t.enableVertexAttribArray(d),t.vertexAttribPointer(d,4,t.FLOAT,!1,28,12)}t.bindVertexArray(null),this.skyVao=t.createVertexArray(),t.bindVertexArray(this.skyVao);const n=t.createBuffer();t.bindBuffer(t.ARRAY_BUFFER,n),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),t.STATIC_DRAW);const o=t.getAttribLocation(this.skyProg,"aPos");t.enableVertexAttribArray(o),t.vertexAttribPointer(o,2,t.FLOAT,!1,0,0),this.waterVao=t.createVertexArray(),t.bindVertexArray(this.waterVao),this.waterVbo=t.createBuffer(),t.bindBuffer(t.ARRAY_BUFFER,this.waterVbo),t.bufferData(t.ARRAY_BUFFER,T*L*N*4,t.DYNAMIC_DRAW),this.bindWaterAttribs();const r=new Uint32Array((T-1)*(L-1)*6);let a=0;for(let h=0;h<T-1;h++)for(let d=0;d<L-1;d++){const p=h*L+d,b=p+1,g=p+L,x=g+1;r[a++]=p,r[a++]=g,r[a++]=b,r[a++]=b,r[a++]=g,r[a++]=x}const i=t.createBuffer();t.bindBuffer(t.ELEMENT_ARRAY_BUFFER,i),t.bufferData(t.ELEMENT_ARRAY_BUFFER,r,t.STATIC_DRAW),this.waterCount=r.length,this.oceanVao=t.createVertexArray(),t.bindVertexArray(this.oceanVao);const c=t.createBuffer();t.bindBuffer(t.ARRAY_BUFFER,c),this.oceanVbo=c,t.bufferData(t.ARRAY_BUFFER,N*4,t.STATIC_DRAW),this.bindWaterAttribs(),this.oceanCount=0,this.capVao=t.createVertexArray(),t.bindVertexArray(this.capVao),this.capVbo=t.createBuffer(),t.bindBuffer(t.ARRAY_BUFFER,this.capVbo),t.bufferData(t.ARRAY_BUFFER,(L+8)*3*2*4*2,t.DYNAMIC_DRAW);const l=t.getAttribLocation(this.capProg,"aXY");t.enableVertexAttribArray(l),t.vertexAttribPointer(l,2,t.FLOAT,!1,0,0),this.sprayVao=t.createVertexArray(),t.bindVertexArray(this.sprayVao),this.sprayVbo=t.createBuffer(),t.bindBuffer(t.ARRAY_BUFFER,this.sprayVbo),t.bufferData(t.ARRAY_BUFFER,at.MAX*16,t.DYNAMIC_DRAW);const f=t.getAttribLocation(this.sprayProg,"aP");t.enableVertexAttribArray(f),t.vertexAttribPointer(f,4,t.FLOAT,!1,0,0),t.bindVertexArray(null),this.breakTex=t.createTexture(),t.bindTexture(t.TEXTURE_2D,this.breakTex),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE)}gl;skyProg;bedProg;waterProg;capProg;sprayProg;ovlProg;ovlVao;ovlVbo;ovlCount=0;depthColor=!1;xray=!1;yScale=1;lastInvVP=null;skyVao;bedVao=null;bedVbo=null;bedIbo=null;bedCount=0;waterVao;waterVbo;waterCount=0;oceanVao;oceanCount=0;oceanVbo=null;breakOnWater=!1;showBreak=!0;capVao;capVbo;sprayVao;sprayVbo;breakTex;breakMap=new Float32Array(260*128*2);breakBytes=new Uint8Array(260*128*4);breakDirty=!0;sun=Jn([-.55,.5,.25]);contours=!0;wind=null;bathy=null;bindWaterAttribs(){const e=this.gl,t=this.waterProg,n=4,o=e.getAttribLocation(t,"aPos"),r=e.getAttribLocation(t,"aNrm"),a=e.getAttribLocation(t,"aAttr");e.enableVertexAttribArray(o),e.vertexAttribPointer(o,3,e.FLOAT,!1,N*n,0),e.enableVertexAttribArray(r),e.vertexAttribPointer(r,3,e.FLOAT,!1,N*n,3*n),e.enableVertexAttribArray(a),e.vertexAttribPointer(a,3,e.FLOAT,!1,N*n,6*n)}setBathymetry(e,t=!1){const n=this.gl;this.bathy=e;const o=-220,r=O+400,a=-400,i=B+400,c=300,l=240,f=(w,k,P,S,z)=>w<.15?k+(S-k)*(w/.15):w>.85?z+(P-z)*((w-.85)/.15):S+(z-S)*((w-.15)/.7),h=new Float32Array(c*l*7),d=(w,k)=>e.bed(Math.max(0,w),Math.min(B,Math.max(0,k)));for(let w=0;w<l;w++)for(let k=0;k<c;k++){const P=f(k/(c-1),o,r,-10,O+5),S=f(w/(l-1),a,i,-5,B+5),z=(w*c+k)*7;h[z]=P,h[z+1]=d(P,S),h[z+2]=S,h[z+6]=e.rock(Math.max(0,P),Math.min(B,Math.max(0,S)))}for(let w=0;w<l;w++)for(let k=0;k<c;k++){const P=(w*c+k)*7,[S,z]=[k>0?P-7:P,k<c-1?P+7:P],[F,j]=[w>0?P-7*c:P,w<l-1?P+7*c:P],q=(h[z+1]-h[S+1])/(h[z]-h[S]),V=(h[j+1]-h[F+1])/(h[j+2]-h[F+2]),xt=1/Math.sqrt(1+q*q+V*V);h[P+3]=-q*xt,h[P+4]=xt,h[P+5]=-V*xt}const p=new Uint32Array((c-1)*(l-1)*6);let b=0;for(let w=0;w<l-1;w++)for(let k=0;k<c-1;k++){const P=w*c+k;p[b++]=P,p[b++]=P+c,p[b++]=P+1,p[b++]=P+1,p[b++]=P+c,p[b++]=P+c+1}this.buildSkirt(d);const g=Zn(e),x=new Float32Array(h.length+g.length);x.set(h),x.set(g,h.length);const m=new Uint32Array(p.length+g.length/7);m.set(p);for(let w=0;w<g.length/7;w++)m[p.length+w]=c*l+w;this.bedVao||(this.bedVao=n.createVertexArray()),n.bindVertexArray(this.bedVao);const y=this.bedVbo??=n.createBuffer();n.bindBuffer(n.ARRAY_BUFFER,y),n.bufferData(n.ARRAY_BUFFER,x,n.STATIC_DRAW);const v=this.bedProg,E=n.getAttribLocation(v,"aPos"),A=n.getAttribLocation(v,"aNrm"),u=n.getAttribLocation(v,"aRock");n.enableVertexAttribArray(E),n.vertexAttribPointer(E,3,n.FLOAT,!1,28,0),n.enableVertexAttribArray(A),n.vertexAttribPointer(A,3,n.FLOAT,!1,28,12),n.enableVertexAttribArray(u),n.vertexAttribPointer(u,1,n.FLOAT,!1,28,24);const M=this.bedIbo??=n.createBuffer();n.bindBuffer(n.ELEMENT_ARRAY_BUFFER,M),n.bufferData(n.ELEMENT_ARRAY_BUFFER,m,n.STATIC_DRAW),this.bedCount=m.length,n.bindVertexArray(null),!t&&(this.breakMap.fill(0),this.breakDirty=!0)}buildSkirt(e){const t=this.gl,n=[],o=-9.5,r=C(0),a=C(T-1),i=(f,h)=>n.push(f,-.01,h,0,1,0,0,0,Math.max(0,-.01-e(f,h))),c=(f,h,d,p,b,g)=>{for(let x=0;x<g;x++)for(let m=0;m<b;m++){const y=f+(h-f)*m/b,v=f+(h-f)*(m+1)/b,E=d+(p-d)*x/g,A=d+(p-d)*(x+1)/g;i(y,E),i(y,A),i(v,E),i(v,E),i(y,A),i(v,A)}},l=2500;c(-l,o,-l,B+l,4,8),c(o,O+40,-260,r,70,14),c(o,O+40,a,B+260,70,14),c(o,O+40,-l,-260,4,2),c(o,O+40,B+260,B+l,4,2),t.bindBuffer(t.ARRAY_BUFFER,this.oceanVbo),t.bufferData(t.ARRAY_BUFFER,new Float32Array(n),t.STATIC_DRAW),this.oceanCount=n.length/N}addOnsets(e){for(let o=0;o<e.length;o+=3){const r=e[o]/O*260,a=e[o+1]/B*128,i=e[o+2];for(let c=-1;c<=1;c++)for(let l=-2;l<=2;l++){const f=Math.round(r+l),h=Math.round(a+c);if(f<0||f>=260||h<0||h>=128)continue;const d=Math.exp(-(l*l)/2-c*c),p=(h*260+f)*2;this.breakMap[p]=Math.min(1,this.breakMap[p]+.22*d),this.breakMap[p+1]=this.breakMap[p+1]*.9+i*.1}}e.length&&(this.breakDirty=!0)}uploadBreak(){const e=this.gl,t=260*128;for(let n=0;n<t;n++)this.breakBytes[4*n]=Math.round(this.breakMap[2*n]*255),this.breakBytes[4*n+1]=Math.round(this.breakMap[2*n+1]*255),this.breakBytes[4*n+3]=255;e.bindTexture(e.TEXTURE_2D,this.breakTex),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,260,128,0,e.RGBA,e.UNSIGNED_BYTE,this.breakBytes),this.breakDirty=!1}resize(){const e=Math.min(window.devicePixelRatio||1,2),t=Math.floor(this.canvas.clientWidth*e),n=Math.floor(this.canvas.clientHeight*e);(this.canvas.width!==t||this.canvas.height!==n)&&(this.canvas.width=t,this.canvas.height=n)}setCommon(e,t,n,o,r){const a=this.gl;a.useProgram(e);const i=c=>a.getUniformLocation(e,c);a.uniformMatrix4fv(i("uVP"),!1,n),a.uniform3fv(i("uSun"),this.sun),a.uniform3fv(i("uCam"),t.eye),a.uniform1f(i("uTime"),o),a.uniform1f(i("uCut"),r)}render(e,t,n,o,r){const a=this.gl;this.resize();const i=this.canvas.width,c=this.canvas.height;a.viewport(0,0,i,c);const l=Cn(e.fov*Math.PI/180,i/c,.3,4e3),f=$n(e.eye,e.target,[0,1,0]);if(this.yScale!==1)for(let m=4;m<8;m++)f[m]*=this.yScale;const h=Dn(l,f);this.lastInvVP=de(h);const d=r.on?C(r.slice):1e9;a.clearColor(.6,.8,.95,1),a.clearStencil(0),a.clear(a.COLOR_BUFFER_BIT|a.DEPTH_BUFFER_BIT|a.STENCIL_BUFFER_BIT),a.disable(a.DEPTH_TEST),a.disable(a.BLEND),this.setCommon(this.skyProg,e,h,o,d),a.uniformMatrix4fv(a.getUniformLocation(this.skyProg,"uInvVP"),!1,de(h)),a.bindVertexArray(this.skyVao),a.drawArrays(a.TRIANGLES,0,3),a.enable(a.DEPTH_TEST),a.depthFunc(a.LEQUAL),a.disable(a.CULL_FACE),this.bedVao&&(this.breakDirty&&this.uploadBreak(),this.setCommon(this.bedProg,e,h,o,d),a.uniform1f(a.getUniformLocation(this.bedProg,"uContours"),this.contours?1:0),a.uniform1f(a.getUniformLocation(this.bedProg,"uBreakOn"),this.showBreak?1:0),a.uniform1f(a.getUniformLocation(this.bedProg,"uDepthColor"),this.depthColor?1:0),a.uniform2f(a.getUniformLocation(this.bedProg,"uDomain"),O,B),a.activeTexture(a.TEXTURE0),a.bindTexture(a.TEXTURE_2D,this.breakTex),a.uniform1i(a.getUniformLocation(this.bedProg,"uBreak"),0),a.bindVertexArray(this.bedVao),a.drawElements(a.TRIANGLES,this.bedCount,a.UNSIGNED_INT,0)),r.on&&this.bathy&&this.drawCaps(e,h,o,r.slice,r.poly),a.enable(a.BLEND),a.blendFunc(a.ONE,a.ONE_MINUS_SRC_ALPHA),this.setCommon(this.waterProg,e,h,o,d),a.uniform1f(a.getUniformLocation(this.waterProg,"uBreakOn"),this.breakOnWater?1:0),a.uniform1f(a.getUniformLocation(this.waterProg,"uXray"),this.xray||this.depthColor?1:0),a.uniform2f(a.getUniformLocation(this.waterProg,"uDomain"),O,B);const p=this.wind?Math.hypot(this.wind.x,this.wind.z):0,[b,g]=p>.1?[this.wind.x/p,this.wind.z/p]:[1,0],x=p*(b<0?1+.6*b:1);a.uniform2f(a.getUniformLocation(this.waterProg,"uWind"),b,g),a.uniform2f(a.getUniformLocation(this.waterProg,"uChop"),this.wind?Math.min(.22,.02+.016*x):.06,Math.min(1,Math.max(0,(x-6.5)/6))),a.activeTexture(a.TEXTURE0),a.bindTexture(a.TEXTURE_2D,this.breakTex),a.uniform1i(a.getUniformLocation(this.waterProg,"uBreak"),0),a.bindBuffer(a.ARRAY_BUFFER,this.waterVbo),a.bufferSubData(a.ARRAY_BUFFER,0,t),a.bindVertexArray(this.waterVao),a.drawElements(a.TRIANGLES,this.waterCount,a.UNSIGNED_INT,0),r.on||(a.bindVertexArray(this.oceanVao),a.drawArrays(a.TRIANGLES,0,this.oceanCount)),n.count&&(a.depthMask(!1),a.useProgram(this.sprayProg),a.uniformMatrix4fv(a.getUniformLocation(this.sprayProg,"uVP"),!1,h),a.uniform1f(a.getUniformLocation(this.sprayProg,"uScale"),c*.5),a.bindBuffer(a.ARRAY_BUFFER,this.sprayVbo),a.bufferSubData(a.ARRAY_BUFFER,0,n.p.subarray(0,n.count*4)),a.bindVertexArray(this.sprayVao),a.drawArrays(a.POINTS,0,n.count),a.depthMask(!0)),this.ovlCount&&(a.disable(a.DEPTH_TEST),a.useProgram(this.ovlProg),a.uniformMatrix4fv(a.getUniformLocation(this.ovlProg,"uVP"),!1,h),a.bindVertexArray(this.ovlVao),a.drawArrays(a.TRIANGLES,0,this.ovlCount),a.enable(a.DEPTH_TEST)),a.disable(a.BLEND),a.bindVertexArray(null)}setOverlay(e,t){const n=this.gl;n.bindBuffer(n.ARRAY_BUFFER,this.ovlVbo),n.bufferData(n.ARRAY_BUFFER,e.subarray(0,t*7),n.DYNAMIC_DRAW),this.ovlCount=t}pickGround(e,t){const n=this.lastInvVP;if(!n)return null;const o=this.canvas.getBoundingClientRect(),r=(e-o.left)/o.width*2-1,a=1-(t-o.top)/o.height*2,i=d=>{const p=[r,a,d,1],b=[0,0,0,0];for(let g=0;g<4;g++)for(let x=0;x<4;x++)b[g]+=n[x*4+g]*p[x];return[b[0]/b[3],b[1]/b[3],b[2]/b[3]]},c=i(-1),l=i(1),f=l[1]-c[1];if(Math.abs(f)<1e-9)return null;const h=-c[1]/f;return h<0||h>1?null:[c[0]+(l[0]-c[0])*h,c[2]+(l[2]-c[2])*h]}drawCaps(e,t,n,o,r){const a=this.gl,i=this.bathy,c=C(o),l=-16,f=[];for(let k=0;k<r.length;k+=2)f.push(r[k],Math.max(r[k+1],l+.01));const h=f[f.length-2],d=f[0];f.push(h,l,d,l);const p=f.length/2,b=[],g=d,x=l-1;for(let k=0;k<p;k++){const P=(k+1)%p;b.push(g,x,f[2*k],f[2*k+1],f[2*P],f[2*P+1])}const m=[],y=-10,v=O+10,E=360;let A=y,u=i.bed(0,c);for(let k=1;k<=E;k++){const P=y+(v-y)*k/E,S=i.bed(Math.max(0,P),c);m.push(A,u,A,l,P,S,P,S,A,l,P,l),A=P,u=S}const M=new Float32Array(b.length+m.length+12);M.set(b,0),M.set(m,b.length);const w=[y,l,v,l,y,12,y,12,v,l,v,12];M.set(w,b.length+m.length),a.bindBuffer(a.ARRAY_BUFFER,this.capVbo),a.bufferData(a.ARRAY_BUFFER,M,a.DYNAMIC_DRAW),a.bindVertexArray(this.capVao),this.setCommon(this.capProg,e,t,n,1e9),a.uniform1f(a.getUniformLocation(this.capProg,"uZ"),c),a.uniform4f(a.getUniformLocation(this.capProg,"uColor"),1,1,1,1),a.enable(a.STENCIL_TEST),a.stencilMask(128),a.stencilFunc(a.ALWAYS,128,255),a.stencilOp(a.KEEP,a.KEEP,a.REPLACE),a.uniform1f(a.getUniformLocation(this.capProg,"uMode"),1),a.drawArrays(a.TRIANGLES,b.length/2,m.length/2),a.colorMask(!1,!1,!1,!1),a.depthMask(!1),a.stencilMask(1),a.stencilFunc(a.ALWAYS,0,255),a.stencilOp(a.KEEP,a.KEEP,a.INVERT),a.drawArrays(a.TRIANGLES,0,b.length/2),a.colorMask(!0,!0,!0,!0),a.depthMask(!0),a.stencilFunc(a.EQUAL,1,255),a.stencilOp(a.KEEP,a.KEEP,a.KEEP),a.uniform1f(a.getUniformLocation(this.capProg,"uMode"),0),a.drawArrays(a.TRIANGLES,(b.length+m.length)/2,6),a.stencilMask(255),a.disable(a.STENCIL_TEST)}}function Zn(s){const e=[],t=(i,c,l,f=0,h=0)=>{const[d,p,b,g]=[Math.cos(f),Math.sin(f),Math.cos(h),Math.sin(h)];n(i,c,l,x=>{const m=x[0]*b-x[1]*g,y=x[0]*g+x[1]*b;return[m*d-x[2]*p,y,m*p+x[2]*d]})},n=(i,c,l,f)=>{for(let h=0;h<3;h++)for(const d of[-1,1]){const p=[0,0,0];p[h]=d;const b=f(p),g=(h+1)%3,x=(h+2)%3;for(const[m,y]of[[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){const v=[0,0,0];v[h]=d*c[h],v[g]=m*c[g],v[x]=y*c[x];const E=f(v);e.push(i[0]+E[0],i[1]+E[1],i[2]+E[2],b[0],b[1],b[2],l)}}};for(const{c:i,h:c,axes:l}of s.beams)n(i,c,2,f=>[0,1,2].map(h=>l[0][h]*f[0]+l[1][h]*f[1]+l[2][h]*f[2]));const o=s.structure;if(o?.kind!=="jetty")return e;if(o.footprint<8){const i=(o.tipX+o.endX)/2,c=s.bed(i,o.z)+.4,l=o.footprint+.25,f=(c+7.8)/2;for(let h=o.tipX-1;h<o.endX+6;h+=6)t([h+2.9,c-f,o.z],[2.95,f,l],3);return t([i+2.5,c-f-.1,o.z],[(o.endX-o.tipX)/2+3.3,f,l-.1],3),t([i+2,c+.15,o.z],[(o.endX-o.tipX)/2+3,.18,l*.75],3),e}let r=11;const a=()=>(r=(r*1103515245+12345)%2147483648,r/2147483648);for(let i=o.tipX-9;i<o.endX+4;i+=1.7)for(let c=-10;c<=10;c+=1.8){const l=i+(a()-.5)*1.2,f=o.z+c+(a()-.5)*1.2,h=.65+.55*a(),d=a()*3.14,p=(a()-.5)*1.2;s.rock(l,f)<.5||t([l,s.bed(l,f),f],[h,h*.75,h*.9],3,d,p)}return e}function Jn(s){const e=Math.hypot(s[0],s[1],s[2])||1;return[s[0]/e,s[1]/e,s[2]/e]}function de(s){const e=new Float32Array(16),t=s;e[0]=t[5]*t[10]*t[15]-t[5]*t[11]*t[14]-t[9]*t[6]*t[15]+t[9]*t[7]*t[14]+t[13]*t[6]*t[11]-t[13]*t[7]*t[10],e[4]=-t[4]*t[10]*t[15]+t[4]*t[11]*t[14]+t[8]*t[6]*t[15]-t[8]*t[7]*t[14]-t[12]*t[6]*t[11]+t[12]*t[7]*t[10],e[8]=t[4]*t[9]*t[15]-t[4]*t[11]*t[13]-t[8]*t[5]*t[15]+t[8]*t[7]*t[13]+t[12]*t[5]*t[11]-t[12]*t[7]*t[9],e[12]=-t[4]*t[9]*t[14]+t[4]*t[10]*t[13]+t[8]*t[5]*t[14]-t[8]*t[6]*t[13]-t[12]*t[5]*t[10]+t[12]*t[6]*t[9],e[1]=-t[1]*t[10]*t[15]+t[1]*t[11]*t[14]+t[9]*t[2]*t[15]-t[9]*t[3]*t[14]-t[13]*t[2]*t[11]+t[13]*t[3]*t[10],e[5]=t[0]*t[10]*t[15]-t[0]*t[11]*t[14]-t[8]*t[2]*t[15]+t[8]*t[3]*t[14]+t[12]*t[2]*t[11]-t[12]*t[3]*t[10],e[9]=-t[0]*t[9]*t[15]+t[0]*t[11]*t[13]+t[8]*t[1]*t[15]-t[8]*t[3]*t[13]-t[12]*t[1]*t[11]+t[12]*t[3]*t[9],e[13]=t[0]*t[9]*t[14]-t[0]*t[10]*t[13]-t[8]*t[1]*t[14]+t[8]*t[2]*t[13]+t[12]*t[1]*t[10]-t[12]*t[2]*t[9],e[2]=t[1]*t[6]*t[15]-t[1]*t[7]*t[14]-t[5]*t[2]*t[15]+t[5]*t[3]*t[14]+t[13]*t[2]*t[7]-t[13]*t[3]*t[6],e[6]=-t[0]*t[6]*t[15]+t[0]*t[7]*t[14]+t[4]*t[2]*t[15]-t[4]*t[3]*t[14]-t[12]*t[2]*t[7]+t[12]*t[3]*t[6],e[10]=t[0]*t[5]*t[15]-t[0]*t[7]*t[13]-t[4]*t[1]*t[15]+t[4]*t[3]*t[13]+t[12]*t[1]*t[7]-t[12]*t[3]*t[5],e[14]=-t[0]*t[5]*t[14]+t[0]*t[6]*t[13]+t[4]*t[1]*t[14]-t[4]*t[2]*t[13]-t[12]*t[1]*t[6]+t[12]*t[2]*t[5],e[3]=-t[1]*t[6]*t[11]+t[1]*t[7]*t[10]+t[5]*t[2]*t[11]-t[5]*t[3]*t[10]-t[9]*t[2]*t[7]+t[9]*t[3]*t[6],e[7]=t[0]*t[6]*t[11]-t[0]*t[7]*t[10]-t[4]*t[2]*t[11]+t[4]*t[3]*t[10]+t[8]*t[2]*t[7]-t[8]*t[3]*t[6],e[11]=-t[0]*t[5]*t[11]+t[0]*t[7]*t[9]+t[4]*t[1]*t[11]-t[4]*t[3]*t[9]-t[8]*t[1]*t[7]+t[8]*t[3]*t[5],e[15]=t[0]*t[5]*t[10]-t[0]*t[6]*t[9]-t[4]*t[1]*t[10]+t[4]*t[2]*t[9]+t[8]*t[1]*t[6]-t[8]*t[2]*t[5];let n=t[0]*e[0]+t[1]*e[4]+t[2]*e[8]+t[3]*e[12];n=n?1/n:0;for(let o=0;o<16;o++)e[o]*=n;return e}export{no as B,_ as D,kt as G,O as L,T as N,eo as P,U as S,D as U,oo as W,L as a,N as b,En as c,B as d,io as e,ro as f,at as g,to as h,so as i,An as j,ao as p,C as s,Ut as w};
