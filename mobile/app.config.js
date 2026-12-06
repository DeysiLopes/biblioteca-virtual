// app.config.js — estende app.json com a config dinâmica do OAuth Android.
//
// O Google redireciona para `com.googleusercontent.apps.<CLIENT_ID>:/oauth2redirect`
// (convenção AppAuth). Como o client ID vem da env
// EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID (.env local, nunca commitado),
// o intent-filter só é registrado quando a env está definida.
// Sem ela o app funciona local-first normal, só o login Google fica off.

const ANDROID_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '';

module.exports = ({ config }) => {
  const expo = { ...config };
  if (ANDROID_CLIENT_ID) {
    expo.android = {
      ...expo.android,
      intentFilters: [
        ...(expo.android?.intentFilters ?? []),
        {
          action: 'VIEW',
          autoVerify: false,
          category: ['DEFAULT', 'BROWSABLE'],
          data: [{ scheme: `com.googleusercontent.apps.${ANDROID_CLIENT_ID}` }],
        },
      ],
    };
  }
  return expo;
};
