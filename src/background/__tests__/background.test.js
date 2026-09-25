const { encodeRespCommand } = require('../background');

// Mock TextEncoder since it might not be available in standard Node.js without specific setup or older versions
// Jest in modern node (18+) has TextEncoder as a global, but just in case, we can mock or use the global.
// In Node 18+, TextEncoder is on the global object.
if (typeof TextEncoder === 'undefined') {
  const { TextEncoder, TextDecoder } = require('util');
  global.TextEncoder = TextEncoder;
  global.TextDecoder = TextDecoder;
}

describe('encodeRespCommand', () => {
  it('should encode a simple array of strings into RESP format', () => {
    // e.g. ["SET", "key", "value"] -> "*3\r\n$3\r\nSET\r\n$3\r\nkey\r\n$5\r\nvalue\r\n"
    const command = ['SET', 'key', 'value'];
    const arrayBuffer = encodeRespCommand(command);

    const decoder = new TextDecoder('utf-8');
    const resultString = decoder.decode(arrayBuffer);

    expect(resultString).toBe('*3\r\n$3\r\nSET\r\n$3\r\nkey\r\n$5\r\nvalue\r\n');
  });

  it('should convert numbers to strings when encoding', () => {
    // e.g. ["SELECT", 1] -> "*2\r\n$6\r\nSELECT\r\n$1\r\n1\r\n"
    const command = ['SELECT', 1];
    const arrayBuffer = encodeRespCommand(command);

    const decoder = new TextDecoder('utf-8');
    const resultString = decoder.decode(arrayBuffer);

    expect(resultString).toBe('*2\r\n$6\r\nSELECT\r\n$1\r\n1\r\n');
  });

  it('should handle empty arrays', () => {
    // e.g. [] -> "*0\r\n"
    const command = [];
    const arrayBuffer = encodeRespCommand(command);

    const decoder = new TextDecoder('utf-8');
    const resultString = decoder.decode(arrayBuffer);

    expect(resultString).toBe('*0\r\n');
  });

  it('should handle special characters properly', () => {
    // e.g. ["SET", "emoji", "😀"]
    // "😀" byte length is 4.
    const command = ['SET', 'emoji', '😀'];
    const arrayBuffer = encodeRespCommand(command);

    const decoder = new TextDecoder('utf-8');
    const resultString = decoder.decode(arrayBuffer);

    expect(resultString).toBe('*3\r\n$3\r\nSET\r\n$5\r\nemoji\r\n$4\r\n😀\r\n');
  });

  it('should handle empty strings in command array', () => {
    const command = ['SET', 'empty', ''];
    const arrayBuffer = encodeRespCommand(command);

    const decoder = new TextDecoder('utf-8');
    const resultString = decoder.decode(arrayBuffer);

    expect(resultString).toBe('*3\r\n$3\r\nSET\r\n$5\r\nempty\r\n$0\r\n\r\n');
  });
});
