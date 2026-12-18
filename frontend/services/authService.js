import { auth } from './firebase';
import {
  GoogleAuthProvider,
  OAuthProvider,
  createUserWithEmailAndPassword,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

// Public OAuth client IDs from the Firebase project (goone6-549f8).
// Web client ID is used by both platforms to request a Firebase-compatible ID token.
const GOOGLE_WEB_CLIENT_ID =
  '126331559523-av7ilm2jn1dik6dtid0gcec1dninss77.apps.googleusercontent.com';
const GOOGLE_IOS_CLIENT_ID =
  '126331559523-rdpo49uh3o753b2nr8a3e9bek3tu2oti.apps.googleusercontent.com';

const makeAuthError = (code, message) => {
  const error = new Error(message || code);
  error.code = code;
  return error;
};

let googleConfigured = false;

export const registerUser = async (email, password, displayName = '') => {
  const response =
    await createUserWithEmailAndPassword(auth, email, password);
  const user = response.user;
  let verificationSent = true;

  const cleanName = String(displayName || '').trim();
  if (cleanName) {
    try {
      await updateProfile(user, { displayName: cleanName });
    } catch (_) {}
  }

  try {
    await sendEmailVerification(user);
  } catch (_) {
    // The account exists: the verification screen lets the user send the link again.
    verificationSent = false;
  }

  try {
    await signOut(auth);
  } catch (_) {}

  return { user, verificationSent };
};

/**
 * Signs in just long enough to resend the Firebase verification link.
 * The session is closed again so an unverified account never enters the app.
 */
export const resendVerificationEmail = async (email, password) => {
  const response = await signInWithEmailAndPassword(auth, email, password);
  const user = response.user;

  await reload(user).catch(() => {});
  if (user.emailVerified === true) {
    await signOut(auth).catch(() => {});
    return { verified: true };
  }

  await sendEmailVerification(user);
  await signOut(auth).catch(() => {});
  return { verified: false };
};

/**
 * Checks whether the user clicked the verification link.
 * Keeps the Firebase session open only when the email is verified.
 */
export const checkEmailVerification = async (email, password) => {
  const response = await signInWithEmailAndPassword(auth, email, password);
  const user = response.user;

  await reload(user).catch(() => {});
  if (user.emailVerified === true) {
    return { verified: true, user };
  }

  await signOut(auth).catch(() => {});
  return { verified: false, user };
};

export const loginUser = async (email, password) => {
  const response =
    await signInWithEmailAndPassword(auth, email, password);

  return response.user;
};

export const signInWithGoogle = async () => {
  if (Platform.OS === 'web') {
    throw makeAuthError('GOOGLE_SIGNIN_UNAVAILABLE', 'Google sign-in is not available on web.');
  }

  let googleSigninModule = null;
  try {
    googleSigninModule = require('@react-native-google-signin/google-signin');
  } catch (error) {
    throw makeAuthError('GOOGLE_SIGNIN_UNAVAILABLE', 'Google sign-in native module is not available.');
  }

  const { GoogleSignin, statusCodes } = googleSigninModule || {};
  if (!GoogleSignin) {
    throw makeAuthError('GOOGLE_SIGNIN_UNAVAILABLE', 'Google sign-in native module is not available.');
  }

  try {
    if (!googleConfigured) {
      GoogleSignin.configure({
        webClientId: GOOGLE_WEB_CLIENT_ID,
        iosClientId: GOOGLE_IOS_CLIENT_ID,
      });
      googleConfigured = true;
    }

    if (Platform.OS === 'android') {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }

    const response = await GoogleSignin.signIn();
    if (response?.type === 'cancelled') {
      return { cancelled: true };
    }

    const idToken = response?.data?.idToken || response?.idToken;
    if (!idToken) {
      throw makeAuthError('GOOGLE_NO_ID_TOKEN', 'Google did not return an ID token.');
    }

    const credential = GoogleAuthProvider.credential(idToken);
    const result = await signInWithCredential(auth, credential);
    return { cancelled: false, user: result.user };
  } catch (error) {
    if (error?.code === 'SIGN_IN_CANCELLED' || error?.code === String(statusCodes?.SIGN_IN_CANCELLED ?? '')) {
      return { cancelled: true };
    }
    throw error;
  }
};

export const signInWithApple = async () => {
  if (Platform.OS !== 'ios') {
    throw makeAuthError('APPLE_UNAVAILABLE', 'Apple sign-in is only available on iOS.');
  }

  let AppleAuthentication = null;
  try {
    AppleAuthentication = require('expo-apple-authentication');
  } catch (error) {
    throw makeAuthError('APPLE_UNAVAILABLE', 'Apple sign-in module is not available.');
  }

  try {
    const available = await AppleAuthentication.isAvailableAsync();
    if (!available) {
      throw makeAuthError('APPLE_UNAVAILABLE', 'Apple sign-in is not available on this device.');
    }

    const rawNonce = Crypto.randomUUID();
    const hashedNonce = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      rawNonce
    );

    const appleCredential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });

    if (!appleCredential?.identityToken) {
      throw makeAuthError('APPLE_NO_ID_TOKEN', 'Apple did not return an identity token.');
    }

    const provider = new OAuthProvider('apple.com');
    const credential = provider.credential({
      idToken: appleCredential.identityToken,
      rawNonce,
    });
    const result = await signInWithCredential(auth, credential);

    const fullName = [
      appleCredential.fullName?.givenName,
      appleCredential.fullName?.familyName,
    ]
      .filter(Boolean)
      .join(' ');
    if (fullName && result.user && !result.user.displayName) {
      try {
        await updateProfile(result.user, { displayName: fullName });
      } catch (_) {
        // Best effort only; the Firebase account is already signed in.
      }
    }

    return { cancelled: false, user: result.user };
  } catch (error) {
    if (error?.code === 'ERR_REQUEST_CANCELED') {
      return { cancelled: true };
    }
    throw error;
  }
};

export const signInWithPhoneToken = async (customToken) => {
  const result = await signInWithCustomToken(auth, customToken);
  return result.user;
};

export const logoutUser = async () => {
  return signOut(auth);
};

export const resetPassword = (email) => {
  return sendPasswordResetEmail(auth, email);
};
