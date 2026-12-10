import path from 'node:path'

const boundedSetting = (name, ceiling) => {
  const value = Number(process.env[name] ?? ceiling)
  if (!Number.isSafeInteger(value) || value < 1 || value > ceiling) throw new Error('Invalid setting: ' + name)
  return value
}

// The browser's media type is advisory. Prevent it from selecting an extractor
// with different size limits. Actual format validation belongs to the extractor.
const mediaTypes = Object.freeze({
  pptx: Object.freeze(['application/vnd.openxmlformats-officedocument.presentationml.presentation']),
  docx: Object.freeze(['application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  pdf: Object.freeze(['application/pdf']),
  txt: Object.freeze(['text/plain']),
  md: Object.freeze(['text/markdown', 'text/x-markdown', 'text/plain']),
  csv: Object.freeze(['text/csv', 'application/csv', 'application/vnd.ms-excel', 'text/plain']),
})

export const documentUploadPolicy = Object.freeze({
  maxFileBytes: boundedSetting('DOCUMENT_UPLOAD_MAX_FILE_BYTES', 2_500_000),
  maxPptxBytes: boundedSetting('DOCUMENT_UPLOAD_MAX_PPTX_BYTES', 40_000_000),
  maxBatchBytes: boundedSetting('DOCUMENT_UPLOAD_MAX_BATCH_BYTES', 47_185_920),
  maxFiles: 5,
  mediaTypes,
  extensions: Object.freeze(Object.keys(mediaTypes)),
})

export const documentUploadFileLimit = isPowerPoint => Math.min(documentUploadPolicy.maxBatchBytes,
  isPowerPoint ? documentUploadPolicy.maxPptxBytes : documentUploadPolicy.maxFileBytes)

export function uploadFileExtension(fileName, mimeType) {
  const declaredType = mimeType.split(';', 1)[0].trim().toLowerCase()
  const extension = path.extname(fileName).slice(1).toLowerCase()
    || documentUploadPolicy.extensions.find(type => mediaTypes[type][0] === declaredType)
  if (!documentUploadPolicy.extensions.includes(extension)) return null
  return !declaredType || declaredType === 'application/octet-stream' || mediaTypes[extension].includes(declaredType)
    ? extension : null
}
