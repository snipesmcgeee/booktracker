// Both values below are public by design. firestore.rules is what keeps the list private.

// Firebase console -> Project settings -> Your apps -> Web app -> config.
// While this is null, the list saves on this device only.
export const firebaseConfig = null;

// hardcover.app -> Account -> Developer apps -> client ID of a "Single-page app".
// While this is empty, series search is off and series are typed in by hand.
export const hardcoverClientId = '';
