/**
 * Release builds have no internet permission at all (see
 * android/app/src/release/AndroidManifest.xml), so anything that would need the
 * network is hidden there. Debug builds keep it because Metro needs it.
 */
export const OFFLINE_APP = !__DEV__;
