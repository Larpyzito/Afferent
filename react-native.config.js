module.exports = {
  project: {
    ios: {},
    android: {
      packageName: "com.pocketpalai",
    },
  },
  // Afferent is offline. Firebase only served the online benchmark upload, and its native
  // modules crash at startup without a Firebase project, so they are left out of the build.
  dependencies: {
    "@react-native-firebase/app": {platforms: {android: null, ios: null}},
    "@react-native-firebase/app-check": {platforms: {android: null, ios: null}},
  },
  assets: ["./src/assets/fonts"],
};
