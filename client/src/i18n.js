import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import {initReactI18next} from "react-i18next";
import en from "./locales/en/translation.json";
import ar from "./locales/ar/translation.json";

function updateDocumentLanguage(language="en"){
 const lang=language==="ar"?"ar":"en";
 document.documentElement.lang=lang;
 document.documentElement.dir=lang==="ar"?"rtl":"ltr";
 document.title=i18n.t("common.documentTitle");
 document.querySelector('meta[name="description"]')?.setAttribute("content",i18n.t("common.metaDescription"));
}

i18n
 .use(LanguageDetector)
 .use(initReactI18next)
 .init({
  resources:{en:{translation:en},ar:{translation:ar}},
  fallbackLng:"en",
  supportedLngs:["en","ar"],
  load:"languageOnly",
  detection:{
   order:["localStorage"],
   lookupLocalStorage:"i18nextLng",
   caches:["localStorage"],
  },
  interpolation:{escapeValue:false},
 });

i18n.on("languageChanged",updateDocumentLanguage);
i18n.on("initialized",options=>updateDocumentLanguage(options?.lng));
if(i18n.isInitialized)updateDocumentLanguage(i18n.resolvedLanguage||i18n.language);

export default i18n;
