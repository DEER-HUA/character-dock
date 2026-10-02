import { StringDecoder } from 'node:string_decoder'

// Logs share the UART with JSON, so allow longer lines than the protocol's 512 bytes.
const MAX_LINE_BYTES = 16 * 1024

export class NdjsonReceiver {
  private decoder = new StringDecoder('utf8')
  private buffer = ''
  private dropping = false

  push(chunk: Buffer, onLine: (line: string) => void, onOverflow: () => void): void {
    const decoded = this.decoder.write(chunk)
    let start = 0
    while (start < decoded.length) {
      const newline = decoded.indexOf('\n', start)
      const end = newline === -1 ? decoded.length : newline
      if (!this.dropping) {
        this.buffer += decoded.slice(start, end)
        if (Buffer.byteLength(this.buffer, 'utf8') > MAX_LINE_BYTES) {
          this.buffer = ''
          this.dropping = true
          onOverflow()
        }
      }
      if (newline === -1) break
      if (!this.dropping) onLine(this.buffer.replace(/\r+$/, ''))
      this.buffer = ''
      this.dropping = false
      start = newline + 1
    }
  }

  reset(): void {
    this.decoder = new StringDecoder('utf8')
    this.buffer = ''
    this.dropping = false
  }
}
