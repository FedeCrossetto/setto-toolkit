import { analyzeLog } from './logReport'

self.onmessage = (event: MessageEvent<string>) => self.postMessage(analyzeLog(event.data))
