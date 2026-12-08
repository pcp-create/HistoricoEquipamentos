export type RouteVehicle='car'|'truck';
export function routeVehicle(value:unknown):RouteVehicle{if(value===undefined||value==='car')return 'car';if(value==='truck')return 'truck';throw Error('Selecione Carro ou Caminhão.');}
export type RoutePoint={latitude:number;longitude:number};
export type RoadRoute={distance:number;time:number;legs:{distance:number;time:number}[];lines:[number,number][][]};
export const MAX_ROUTE_STOPS=10;
export const routeStopLabel=(index:number)=>String.fromCharCode(65+index);
export function googleRouteUrl(points:RoutePoint[]){
 const coordinate=(p:RoutePoint)=>`${p.latitude},${p.longitude}`;
 const params=new URLSearchParams({api:'1',travelmode:'driving',origin:coordinate(points[0]),destination:coordinate(points[points.length-1])});
 if(points.length>2)params.set('waypoints',points.slice(1,-1).map(coordinate).join('|'));
 return 'https://www.google.com/maps/dir/?'+params;
}
export function parseRoadRoute(body:unknown,legCount:number):RoadRoute{
 const feature=(body as {features?:{properties?:Record<string,unknown>;geometry?:{type:string;coordinates:unknown}}[]})?.features?.[0];
 const p=feature?.properties,geometry=feature?.geometry;
 const number=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
 if(!p||!number(p.distance)||!number(p.time)||!Array.isArray(p.legs)||p.legs.length!==legCount||!p.legs.every(l=>number(l?.distance)&&number(l?.time))||geometry?.type!=='MultiLineString'||!Array.isArray(geometry.coordinates))throw Error('Rota indisponível para estes pontos.');
 const lines:[number,number][][]=geometry.coordinates.map((line:unknown)=>{
  if(!Array.isArray(line)||!line.length)throw Error('Trajeto inválido.');
  return line.map((point:unknown)=>{
   if(!Array.isArray(point)||point.length<2||typeof point[0]!=='number'||typeof point[1]!=='number'||!Number.isFinite(point[0])||!Number.isFinite(point[1])||Math.abs(point[0])>180||Math.abs(point[1])>90)throw Error('Trajeto inválido.');
   return [point[1],point[0]];
  });
 });
 if(!lines.length)throw Error('Trajeto vazio.');
 return {distance:p.distance,time:p.time,legs:p.legs.map(l=>({distance:l.distance,time:l.time})),lines};
}

export type RouteInputStop={kind:'order';key:string}|({kind:'custom'}&RoutePoint);
export function validRouteStops(value:unknown):value is RouteInputStop[]{
 return Array.isArray(value)&&value.length>=2&&value.length<=MAX_ROUTE_STOPS&&value.every(s=>s&&(
  s.kind==='order'?typeof s.key==='string'&&s.key.length>0&&s.key.length<=100:
  s.kind==='custom'&&typeof s.latitude==='number'&&Number.isFinite(s.latitude)&&Math.abs(s.latitude)<=85&&typeof s.longitude==='number'&&Number.isFinite(s.longitude)&&Math.abs(s.longitude)<=180
 ));
}
