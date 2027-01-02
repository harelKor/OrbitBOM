import { hebrew } from "@/lib/tutorials/types";

// The OrbitBOM panel inside Onshape stays English in Hebrew mode, so its buttons are named in English here.
export default hebrew({
  slug: "update-cad",
  title: "עדכון ה-CAD או ה-Basepart",
  summary: "הכניסו את התכנון החדש ביותר מ-Onshape לתלת-ממד של עמוד ה-CAD ולעץ הגרסאות שלו, בלי לגעת ב-BOM: ‏Update CAD ל-Final של מערכת, ‏Update Basepart ל-Basepart שלה.",
  keywords: ["עדכון CAD", "Update CAD", "Basepart", "עדכון Basepart", "תת-גרסה", "יצירת גרסה", "עץ גרסאות", "תלת-ממד", "אישור CAD"],
  intro: `**Update BOM** משנה את מה שצוות הבנייה מייצר. **Update CAD** רק מזיז את **תצוגות התלת-ממד ואת עץ הגרסאות של עמוד ה-CAD** לתכנון כמו שהוא עכשיו, כדי שצוות ה-CAD והמנטורים יוכלו להסתכל עליו ולהגיב, בזמן שה-BOM נשאר כמו שהיה.

> עמודי ה-BOM ממשיכים להראות את גרסת ה-BOM של כל מערכת עד ה-Update BOM הבא. רק עמוד ה-CAD מראה עדכון CAD לפני כן.`,
  steps: [
    {
      title: "לחצו Update system, ואז Update CAD",
      body: `ב-assembly ה-Final של המערכת, פתחו את חלונית **OrbitBOM** ולחצו **Update system**. בחלון שנפתח, לחצו **Update CAD** (*See what changed, then move the 3D views and the CAD version tree to now*).

באריח כתוב *Checking Onshape for changes…* בזמן ש-OrbitParts משווה את ה-assembly לעדכון ה-CAD האחרון.`,
    },
    {
      title: "לעבור על מה שהשתנה",
      body: `**Commit window** מציג כל חלק ששונה. בתוסף של OrbitParts הצבע ליד כל חלק הוא הצבע שלו על המודל של Onshape:

- **Changed**: הצורה שלו השתנתה.
- **Count**: רק כמה יש ממנו השתנה (‎×4 ← ×6).
- **Added** / **Removed**: חדש ב-assembly, או נעלם ממנו.

חלקים שנשארו אותו דבר ורק נמצאים במקום אחר הם שורה אחת, *6 parts only moved*: לחצו עליה כדי לראות את השמות. אם כל המערכת הוזזה כתוב *Everything moved 50 mm together*. אפשר לאשר גם כשחלקים רק זזו.

הקישו על שורה כדי לראות את החלק: על המודל עצמו בתוסף, וכ-**Before → After** בתלת-ממד בשאר המקומות. הקישו על תצוגה כדי לפתוח אותה במסך מלא, עם מדידה, חתך ומתג **לפני | אחרי**.

מתחת לרשימה נמצאות ה-**new interferences** (התנגשויות חדשות), העמוקה ביותר ראשונה (הקישו על אחת כדי לראות את שני החלקים), וכמה המשקל השתנה. אלה רק אזהרות: אפשר לאשר בכל מקרה.

פס אדום **עכשיו בייצור בסדנה** אומר שהחלק מיוצר ממש עכשיו: עדכנו את הסדנה לפני האישור.`,
    },
    {
      title: "גרסת Onshape חדשה, או תת-גרסה",
      body: `בחרו איך העדכון הזה נשמר:

- **Create version** מסומן: ‏OrbitParts יוצרת גרסת Onshape חדשה של התכנון. הקלידו **Version name (optional)**, או השאירו למספר ה-V הבא.
- **Create version** כבוי (ברירת המחדל): זה הופך ל**תת-גרסה** של גרסת ה-Onshape החדשה ביותר, כמו *V12 v1*, ואז *V12 v2*. לא נוצרת גרסת Onshape חדשה, וכך רשימת הגרסאות ב-Onshape נשארת קצרה.`,
    },
    {
      title: "אישור עם Commit CAD",
      body: `לחצו **Commit CAD**. זה הכל או כלום: כל שינוי ברשימה נלקח.

אחר כך באריח כתוב *Updating the 3D views…* בזמן שמודל התלת-ממד והתמונות נבנים מחדש בדפדפן שלכם. השאירו את החלונית פתוחה עד שכתוב משהו כמו *CAD updated as V12 v1. 3D views updated (9 Onshape calls).*`,
    },
    {
      title: "למצוא אותו בעץ הגרסאות",
      body: "בעמוד ה-CAD, בראש עץ הגרסאות של המערכת נמצא עכשיו העדכון. תת-גרסה מופיעה כענף קטן מהגרסה שלה (*V12 v1* מתחת ל-*V12*). הקישו עליה כדי לראות את הרובוט כמו שהיה אז; תפריט ה-**⋮** שלה פותח שוב את חלון האישור הזה לקריאה.",
    },
    {
      title: "ב-Basepart: ‏Update Basepart",
      body: "ל-Basepart אין BOM, אז בבית של החלונית שלו יש **Update Basepart** במקום. זה עובד אותו דבר: חלון אישור, ‏**Create version** או תת-גרסה, ואז **Commit Basepart**.",
    },
  ],
  tips: [
    "רחפו (או החזיקו בטלפון) מעל **Update CAD** ו-**Commit CAD** כדי לראות בערך כמה קריאות Onshape הם משתמשים. Part Studio שלא השתנה לא עולה כלום.",
    "שום דבר לא השתנה? בחלון כתוב *No part changed since the last update*. סמנו **Create version** אם אתם רק רוצים גרסת Onshape של הרגע הזה.",
    "אם עדכון התלת-ממד נכשל אחרי אישור, האישור עדיין שמור. פתחו את עמוד ה-CAD: הוא בונה שם את מה שחסר.",
  ],
  troubleshoot: [
    {
      problem: "“Connect your Onshape account first (Profile → Connect Onshape).”",
      fix: "‏Update CAD רץ על חשבון ה-Onshape שלכם. חברו אותו ב**פרופיל**, ואז לחצו שוב Update system.",
    },
    {
      problem: "“The update didn't get an answer. Check the connection and try again.”",
      fix: "האתר או Onshape לא ענו בזמן. בדקו את האינטרנט, חכו דקה ולחצו שוב על האריח. שום דבר לא נשמר חצי.",
    },
    {
      problem: "“… The 3D views didn't update: …”",
      fix: "עדכון ה-CAD נשמר אבל הבנייה מחדש של התלת-ממד נעצרה (לרוב כי קריאות ה-Onshape של היום נגמרו). נסו שוב אחר כך, או פתחו את עמוד ה-CAD, שמשלים את המודל.",
    },
    {
      problem: "“Onshape is getting too many requests right now”",
      fix: "זו המגבלה הקצרה של Onshape עצמו, לא התקציב של הקבוצה. חכו דקה ונסו שוב.",
    },
  ],
});
