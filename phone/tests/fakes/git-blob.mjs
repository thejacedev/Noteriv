import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';

/** The sha Git gives a blob with this text: the name a server lists a file under. */
export function blobSha(text) {
  return createHash('sha1').update(`blob ${Buffer.byteLength(text, 'utf8')}\0`).update(text, 'utf8').digest('hex');
}
