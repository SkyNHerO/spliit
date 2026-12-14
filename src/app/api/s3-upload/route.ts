import { env } from '@/lib/env'
import { nanoid } from 'nanoid'
import { POST as route } from 'next-s3-upload/route'

export const POST = route.configure({
  key(req, filename) {
    const [, extension] = filename.match(/(\.[^\.]*)$/) ?? [null, '']
    // Short, unguessable keys keep the public receipt URLs compact when they
    // are shared through chat apps. The creation time lives on the document row.
    return `${nanoid(8)}${extension.toLowerCase()}`
  },
  endpoint: env.S3_UPLOAD_ENDPOINT,
  // forcing path style is only necessary for providers other than AWS
  forcePathStyle: !!env.S3_UPLOAD_ENDPOINT,
})
