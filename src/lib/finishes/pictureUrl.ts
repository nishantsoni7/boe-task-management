// The browser's address of a finish picture. The day is in it because staff marks carry the day, and image_path so a new photo shows at once.

import { istToday } from '@/lib/istDate'

export const standardPictureUrl = (x: { id: string; image_path: string }, view: 'thumb' | 'close' | 'copy' | 'chair') =>
  `/api/finishes/standard/${x.id}?view=${view}&v=${x.image_path.slice(-12, -4)}&d=${istToday()}&m=4`
