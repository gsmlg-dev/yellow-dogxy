class NetworkError extends Error {
  constructor(err) {
    super(...arguments);
    this.cause = err;
    this.name = 'NetworkError';
  }
}

class HttpError extends NetworkError {
  constructor() {
    super(...arguments);
    this.statusCode = this.cause?.statusCode;
    this.name = 'HttpError';
  }
}

class HttpNotFoundError extends HttpError {
  constructor() {
    super(...arguments);
    this.name = 'HttpNotFoundError';
  }
}

class HttpServerError extends HttpError {
  constructor() {
    super(...arguments);
    this.name = 'HttpServerError';
  }
}

class ContentTypeRejectedError extends Error {
  constructor() {
    super(...arguments);
    this.name = 'ContentTypeRejectedError';
  }
}

module.exports = {
  NetworkError,
  HttpError,
  HttpNotFoundError,
  HttpServerError,
  ContentTypeRejectedError
};
