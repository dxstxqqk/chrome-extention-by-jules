global.chrome = {
  sockets: {
    tcp: {
      onReceive: {
        addListener: jest.fn(),
      },
      onReceiveError: {
        addListener: jest.fn(),
      },
      create: jest.fn(),
      connect: jest.fn(),
      send: jest.fn(),
      disconnect: jest.fn(),
      close: jest.fn(),
    }
  },
  runtime: {
    onMessage: {
      addListener: jest.fn(),
    }
  }
};
