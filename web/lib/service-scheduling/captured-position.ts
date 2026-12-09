import {locationOf} from "./field-model";

/** A successful GPS callback can still contain an old cached fix. */
export function capturedPosition(position: Pick<GeolocationPosition,"coords"|"timestamp">, now=Date.now()){
  if(!Number.isFinite(position.timestamp)||Math.abs(now-position.timestamp)>30000)
    throw Error("A localização está autorizada, mas o aparelho retornou uma posição antiga. Aguarde uma posição GPS recente e tente novamente. O registro não foi incluído na fila.");
  return locationOf({
    latitude:position.coords.latitude,
    longitude:position.coords.longitude,
    accuracy:position.coords.accuracy,
    at:new Date(position.timestamp).toISOString(),
  },now);
}
