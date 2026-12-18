// Avatar URLs in old profiles identify a storage key. Never fetch a public
// link, forward a signed URL or put the session token into an image src.
const kinds = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const maxPhotoBytes = 5 * 1024 * 1024;

export function photoKey(value, owner, project) {
  if (!owner || typeof value !== 'string' || !/^[a-f0-9-]{36}$/i.test(owner)) return '';
  let key = value;
  if (project) {
    const prefix = project + '/storage/v1/object/public/avatars/';
    if (!key.startsWith(prefix)) return '';
    key = key.slice(prefix.length).split(/[?#]/, 1)[0];
  }
  if (!key.startsWith(owner + '/')) return '';
  const name = key.slice(owner.length + 1);
  return /^[a-z0-9_-][a-z0-9._-]{0,240}\.(?:jpe?g|webp|png)$/i.test(name) ? key : '';
}

// Decode the content as a raster image in the browser. Revoke the local
// object URL even on failure or a change of account while the file loads.
export async function decodePhoto(file) {
  if (!(file instanceof Blob) || !file.size || file.size > maxPhotoBytes || !kinds.has(file.type)) return null;
  const header = new Uint8Array(await file.slice(0,12).arrayBuffer());
  const magic = (...bytes) => bytes.every((v,i) => header[i] === v);
  if (file.type === 'image/png' && !magic(137,80,78,71,13,10,26,10)) return null;
  if (file.type === 'image/jpeg' && !magic(255,216,255)) return null;
  if (file.type === 'image/webp' && (!magic(82,73,70,70) ||
      String.fromCharCode(...header.slice(8,12)) !== 'WEBP')) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.alt = '';
    img.style.cssText = 'width:100%;height:100%;object-fit:cover';
    img.src = url;
    await img.decode();
    return img.naturalWidth && img.naturalHeight ? img : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function loadPhoto(client, key, owner) {
  const path = photoKey(key, owner);
  if (!path) return null;
  const { data, error } = await client.storage.from('avatars').download(path);
  return error ? null : decodePhoto(data);
}
