// No hardware back button in a browser.
const BackHandler = {
  addEventListener: (_event: string, _handler: () => boolean) => ({ remove: () => undefined }),
  removeEventListener: () => undefined,
  exitApp: () => undefined,
};
export default BackHandler;
