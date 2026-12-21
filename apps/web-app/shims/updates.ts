// The website always loads the newest build, so there is no OTA / APK update flow.
export const isEnabled = false;
export const checkForUpdateAsync = async () => ({ isAvailable: false });
export const fetchUpdateAsync = async () => ({ isNew: false });
export const reloadAsync = async () => { window.location.reload(); };
export const useUpdates = () => ({ isUpdatePending: false });
