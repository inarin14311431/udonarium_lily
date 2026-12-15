import * as msgpacklite from 'msgpack-lite';

export namespace MessagePack {
  export function encode(object: unknown): Uint8Array<ArrayBuffer> {
    try {
      return msgpacklite.encode(object) as Uint8Array<ArrayBuffer>;
    } catch (error) {
      console.error(error, object);
    }
    return null;
  }

  export function decode(buffer: Uint8Array): unknown {
    try {
      return msgpacklite.decode(buffer);
    } catch (error) {
      console.error(error, buffer);
    }
    return null;
  }
}
