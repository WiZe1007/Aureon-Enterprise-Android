export const maxAvatarBytes = 512 * 1024;

export function avatarFields(row) {
  const version = row?.avatar_version || null;
  return { avatarVersion: version, avatarUrl: version ? `/api/users/${encodeURIComponent(row.id)}/avatar?v=${encodeURIComponent(version)}` : null };
}

export function avatarData(body, { allowFields, attachmentData, invalid, ApiError }) {
  allowFields(body, ['mime', 'dataBase64', 'version']);
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(body.mime)) invalid('avatar', 'Choose a PNG, JPEG or WebP photo.');
  if (typeof body.dataBase64 === 'string' && body.dataBase64.length > Math.ceil(maxAvatarBytes / 3) * 4) invalid('avatar', 'The prepared photo must be 512 KB or smaller.');
  try {
    const result = attachmentData({name: 'avatar', mime: body.mime, dataBase64: body.dataBase64});
    if (result.bytes.length > maxAvatarBytes) invalid('avatar', 'The prepared photo must be 512 KB or smaller.');
    return result;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    throw new ApiError(error.status, error.code, error.message, {avatar: Object.values(error.fields || {})[0] || error.message});
  }
}

export function checkAvatarVersion(body, user, ApiError) {
  if (body.version !== (user.avatar_version || null)) throw new ApiError(409, 'conflict', 'Your profile photo changed. Review the current photo and try again.');
}
