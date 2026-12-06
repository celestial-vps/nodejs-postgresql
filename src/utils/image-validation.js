export function getVerifiedImageExtension(buffer, declaredMimeType) {
  let detected;
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    detected = { mimeType: 'image/png', extension: 'png' };
  } else if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    detected = { mimeType: 'image/jpeg', extension: 'jpg' };
  } else if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    detected = { mimeType: 'image/webp', extension: 'webp' };
  }

  return detected?.mimeType === declaredMimeType ? detected.extension : null;
}
