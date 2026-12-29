import { hebrew } from "@/lib/tutorials/types";

// The OrbitBOM panel inside Onshape stays English in Hebrew mode, so its buttons are named in English here.
export default hebrew({
  slug: "sync-system",
  title: "קישור וסנכרון של מערכת מ-Onshape",
  summary: "הופכים assembly ב-Onshape ל-BOM של מערכת, ואז מכניסים כל שינוי CAD מאוחר יותר ל-OrbitParts עם Update system. הכל קורה בחלונית OrbitBOM בתוך Onshape.",
  open: "חיבור Onshape בפרופיל שלכם",
  keywords: ["סנכרון", "סנכרון מערכת", "קישור מערכת", "Onshape", "חלונית", "עדכון BOM", "עדכון מערכת", "אישור שינויים", "חלון אישור", "חיבור Onshape", "משיכה מ-Onshape"],
  intro: `**מערכת** (Intake, Drivetrain…) מקבלת את החלקים שלה מ-assembly אחד ב-Onshape, ה-**Final** שלה. מקשרים את ה-assembly הזה פעם אחת מ**חלונית OrbitBOM** בצד הימני של Onshape; מאז, **Update system** באותה חלונית בודק ב-Onshape מה השתנה ומאפשר לאשר את זה ל-BOM כגרסה חדשה.

> קישור ועדכון דורשים את צוות ה-CAD או מנהל. חברי צוות הבנייה רואים את התוצאה ב-BOM.`,
  steps: [
    {
      title: "חיבור חשבון ה-Onshape שלכם (פעם אחת)",
      body: `פתחו את **פרופיל** מתחתית החלונית השמאלית ולחצו **חיבור Onshape**. Onshape מבקש לאשר את OrbitParts; אשרו.

כל חבר צוות מחבר את החשבון שלו: סנכרונים שאתם מתחילים נספרים במכסת הקריאות היומית של החשבון שלכם, וכך המגבלה של Onshape מתחלקת בין כל הקבוצה. הפרופיל מראה כמה השתמשתם היום.`,
    },
    {
      title: "פתיחת חלונית OrbitBOM ב-assembly שלכם",
      body: `ב-Onshape, פתחו את ה-assembly ה-**Final** של המערכת (זה שהחלקים שלו צריכים להיות ב-BOM) ב-**workspace** שלו, לא בגרסה. בקצה הימני של המסך, לחצו על הסמל של **OrbitBOM**. החלונית נפתחת ליד המודל.

בפעם הראשונה, לחצו **Sign in**. החלונית מציגה קוד כמו *K7PQ-4XWM* ונפתח חלון קטן: התחברו עם חשבון ה-Google של הקבוצה אם הוא מבקש, הקלידו את הקוד מהחלונית ולחצו **Sign in to the panel**. כשכתוב *Signed in. You can close this window*, סגרו אותו; החלונית נטענת מחדש לבד וזוכרת אתכם 60 יום. בשורה העליונה שלה כתוב כמי היא מחוברת; **Sign out** שם מנתק את כל החלוניות שלכם. הקלידו רק קוד שהחלונית שלכם מציגה, אף פעם לא קוד שמישהו שלח לכם.`,
    },
    {
      title: "קישור לרובוט ולמערכת",
      body: `assembly שעוד לא קושר מראה **Sync it as a system's Final**:

1. בחרו את ה-**Robot**.
2. אם לרובוט יש מערכת שעד עכשיו יש לה רק Basepart, מופיעה רשימת **System**: בחרו את המערכת הזו, או **New system…**. למערכת חדשה, הקלידו את **System name** (למשל *Intake*).
3. לחצו **Sync as system Final**. כתוב *Linking and syncing…* בזמן שזה עובד.

‏OrbitParts קוראת מיד את ה-BOM של ה-assembly והחלונית עוברת לבית של המערכת: **Update system**, **Comment**, **View BOM**, **View CAD** ו-**Insert**. תצוגות התלת-ממד מתעדכנות לבד תוך דקה או שתיים; תמונות החלקים מופיעות בפעם הבאה שחבר CAD פותח תצוגת תלת-ממד.

> מנהלים רואים קודם **Is this the whole robot's Final?**: זה מקשר את ה-assembly עם כל המערכות שבו לרובוט עצמו. למערכת אחת, השתמשו בטופס שמתחתיו.`,
    },
    {
      title: "אחרי שינוי ב-CAD: ‏Update system ← Update BOM",
      body: `כשהתכנון משתנה, לחצו **Update system** בחלונית, ואז **Update BOM**. ‏OrbitParts משווה את ה-assembly לגרסה האחרונה של ה-BOM.

- שום דבר לא השתנה: נפתח חלון **Up to date**, ובאריח כתוב *BOM is up to date with Onshape*.
- משהו השתנה: נפתח **Commit window** עם כל השינויים.`,
    },
    {
      title: "בדיקת השינויים ואישור שלהם",
      body: `כל שינוי מסומן **Added**, **Modified**, **Properties** או **Removed**; הקישו על אחד כדי לראות את הצורה שלו לפני ואחרי, ועל תצוגה כדי לפתוח אותה במסך מלא עם כלי התלת-ממד. פס אדום **עכשיו בייצור בסדנה** אומר שהחלק מיוצר ממש עכשיו: עדכנו את הסדנה.

כתבו מה השתנה ב-**What changed** (רשות, למשל *זרוע intake קצרה יותר*), השאירו את **Update the 3D views and pictures too** מסומן, ולחצו **Commit changes**. ‏OrbitParts שומרת את גרסת ה-BOM החדשה ויוצרת גרסה תואמת ב-Onshape בשם *V… BOM release*.

אפשר גם לאשר שינוי בודד לבד מהשורה שלו.`,
    },
    {
      title: "או להתחיל מעמוד המערכת",
      body: "בעמוד של המערכת ב-OrbitParts, לחברי CAD יש כפתור **עדכון מערכת** למעלה. הוא עושה את אותה בדיקה. כשנמצאו שינויים שעוד לא אושרו, העמוד מראה **N שינויים מחכים ב-Onshape**: הקישו עליו כדי לפתוח שוב את חלון האישור.",
    },
  ],
  tips: [
    "החזיקו או רחפו מעל **Update BOM**, **Update CAD** או **Commit changes** כדי לראות בערך כמה קריאות Onshape זה ישתמש. לקבוצה יש תקציב שנתי משותף, אז בדקו לפני שלוחצים שוב ושוב.",
    "הורידו את הסימון מ-**Update the 3D views and pictures too** כשרק ה-BOM והקבצים שצוות הבנייה מוריד צריכים להשתנות. זה חוסך קריאות Onshape; התלת-ממד יתעדכן בעדכון הבא שבו זה מסומן.",
    "**Update CAD** (ליד Update BOM) מזיז את התלת-ממד של המערכת ואת עץ גרסאות ה-CAD שלה בלי לגעת ב-BOM. ראו [עדכון ה-CAD או ה-Basepart](/tutorials/onshape/update-cad).",
    "**שני גדלים תחת שם אחד** בחלון האישור: חלק (בדרך כלל ציר) נמצא בשני אורכים עם אותו שם, וה-BOM סופר אותם כחלק אחד. כתבו את האורך בשם החלק ב-Onshape, למשל *Hex shaft 520*, ואז לחצו שוב על Update system.",
    "תגובות פתוחות מופיעות בצד ימין של חלון האישור: סמנו את אלה שהגרסה הזו מתקנת והן עוברות ל**לבדיקה** אצל מנטור.",
  ],
  troubleshoot: [
    {
      problem: "החלונית אומרת לפתוח את ה-workspace של המסמך, לא גרסה",
      fix: "קישור צריך את ה-workspace החי. ב-Onshape, חזרו ל-workspace הראשי (בראש גרף הגרסאות), ופתחו שוב את ה-assembly ואת החלונית.",
    },
    {
      problem: "“Connect Onshape on your OrbitParts profile page to pull the parts”",
      fix: "חשבון ה-Onshape שלכם עוד לא מחובר. עשו את שלב 1, ואז פתחו שוב את החלונית. הקישור עובד גם בלי זה, אבל החלקים מגיעים רק אחרי העדכון הראשון מחשבון מחובר.",
    },
    {
      problem: "“That system already has its Final assembly”",
      fix: "כל מערכת קוראת את ה-BOM שלה מ-assembly אחד. בחרו **New system…**, או פתחו את ה-assembly שהמערכת הזו כבר מקושרת אליו.",
    },
    {
      problem: "“BOM is up to date with Onshape”, אבל התלת-ממד נראה ישן",
      fix: "לחצו **Rebuild 3D model** בחלון הזה. הוא קורא שוב את ה-assembly בשביל תצוגות התלת-ממד בלי ליצור גרסת BOM.",
    },
    {
      problem: "החלונית לא מראה כלום, או “Open this panel from an Onshape assembly”",
      fix: "החלונית עובדת רק בתוך לשונית assembly או Part Studio. קודם לחצו על לשונית בתחתית Onshape, ואז על הסמל של OrbitBOM.",
    },
  ],
});
