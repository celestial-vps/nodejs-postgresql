let publisher = async () => {};

export function setPaymentStatusPublisher(callback) {
  publisher = callback;
}

export function publishPaymentStatus(event) {
  return publisher(event);
}
