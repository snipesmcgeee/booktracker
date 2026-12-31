// Both values below are public by design. firestore.rules is what keeps the list private.

// Firebase console -> Project settings -> Your apps -> Web app -> config.
// Set to null to save on this device only.
export const firebaseConfig = {
  apiKey: 'AIzaSyB9Z_JOO3C39FGoFsW85VHX38-x-wat15k',
  authDomain: 'booktracker-81af1.firebaseapp.com',
  projectId: 'booktracker-81af1',
  storageBucket: 'booktracker-81af1.firebasestorage.app',
  messagingSenderId: '423504878235',
  appId: '1:423504878235:web:bdc77e4d82c3a35bdbc43e',
};

// hardcover.app -> Account -> Developer apps -> client ID of a "Single-page app".
// If this is empty, series search is off and series are typed in by hand.
export const hardcoverClientId = 'dfe8c31a-9d32-4c2a-b786-b4fb6cc6b864';
