// Legacy opaque RGB codes and the cutout sentinel keep their original values.
const BASE=0x1000000;
export const CUTOUT=BASE+1;
export const validLED=v=>Number.isInteger(v)&&v>=0&&(v<=CUTOUT||v>=2*BASE&&v<=0xffffffff);
export function ledAlpha(v){return v===CUTOUT?0:v<2*BASE?255:Math.floor(v/BASE)-1;}
export function ledRGB(v,off=0x17232c){return !v||v===CUTOUT?off:v<2*BASE?v-1:v%BASE;}
export function setOpacity(value,percent,ink,off){
 const alpha=Math.round(Math.max(0,Math.min(100,percent))*255/100);
 if(!alpha)return CUTOUT;
 const rgb=ledRGB(value===CUTOUT?ink:value,off);
 if(alpha===255)return value===0?0:rgb+1;
 return (alpha+1)*BASE+rgb;
}
