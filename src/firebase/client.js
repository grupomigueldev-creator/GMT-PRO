import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { getAuth, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyD72G0up1Kt5XD2kcr_ZuF7pDK0rbnQFbo",
  authDomain: "gmt-pro.firebaseapp.com",
  projectId: "gmt-pro",
  storageBucket: "gmt-pro.firebasestorage.app",
  messagingSenderId: "832489182315",
  appId: "1:832489182315:web:ea473b4e45f55a84a78d2e"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
