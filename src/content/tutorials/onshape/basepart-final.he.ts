import { hebrew } from "@/lib/tutorials/types";

// The OrbitBOM panel inside Onshape stays English in Hebrew mode, so its buttons are named in English here.
export default hebrew({
  slug: "basepart-final",
  title: "התחלת מערכת מה-Basepart שלה (Part Studio)",
  summary: "הציגו מערכת בתלת-ממד בזמן שהיא עדיין תכנון של סקיצות ובלוקים ב-Part Studio: סנכרנו אותה כ-Basepart של המערכת, החליפו אותה ב-assembly שלה אחר כך, ואז קשרו את ה-Final assembly שלה בשביל ה-BOM.",
  open: "פתיחת ה-Basepart בעמוד ה-CAD",
  keywords: ["Basepart", "Final", "Part Studio", "סקיצה", "תכנון מוקדם", "החלפה", "assembly", "תלת-ממד"],
  intro: `לכל מערכת יכולים להיות שני מודלים בתלת-ממד:

- ה-**Basepart**: התכנון המוקדם, לרוב Part Studio אחד עם הסקיצות והבלוקים הראשיים. הוא רק להסתכלות ולתגובות; **אין לו BOM**.
- ה-**Final**: ה-assembly האמיתי. ה-BOM של המערכת נקרא רק מה-Final שלה (ראו [קישור וסנכרון של מערכת](/tutorials/onshape/sync-system)).

אפשר להתחיל מערכת מכל אחד מהם ולהוסיף את השני אחר כך. בעמוד ה-CAD מתג **Basepart | Final** מחליף ביניהם.`,
  steps: [
    {
      title: "פתיחת החלונית ב-Part Studio",
      body: `ב-Onshape, פתחו את ה-Part Studio של המערכת ב-**workspace** שלו (לא בגרסה) ולחצו על הסמל של **OrbitBOM** בקצה הימני.

‏Part Studio שעוד לא קושר מראה **Sync as system Basepart**: *Shown in the system's Basepart 3D view. The BOM comes later, from its Final assembly.*`,
    },
    {
      title: "בחירת הרובוט והמערכת",
      body: `בחרו את ה-**Robot**, ואז הקלידו את **System name** (למשל *Intake*). אם לרובוט יש מערכת שעד עכשיו יש לה רק Final, מופיעה גם רשימת **System**: בחרו בה כדי לתת למערכת הזו את ה-Basepart שלה.

תחת **Geometry sketches**, סמנו את הסקיצות שתצוגות התלת-ממד צריכות לצייר (הקלידו שם כמו *Geometry* ולחצו **Tick** כדי לסמן את כולן בבת אחת). אפשר לשנות אותן אחר כך מהאריח **Geometry**.`,
    },
    {
      title: "לחצו Sync as system Basepart",
      body: `לחצו **Sync as system Basepart** (כתוב *Syncing…*). החלונית עוברת לבית של ה-Basepart: בשורה הקטנה למעלה כתוב *Robot · Basepart*, עם האריחים **Update Basepart**, **Comment**, **View CAD** ו-**Insert**, וכפתור קטן **Geometry** ליד השם.

התלת-ממד של ה-Basepart מופיע בעמוד ה-CAD כשבוחרים **Basepart**.`,
    },
    {
      title: "אחר כך: להחליף אותו ב-assembly",
      body: `כשהתכנון גדל ל-assembly **באותו מסמך Onshape**, פתחו את ה-assembly הזה ואת החלונית. היא מציעה רק **Replace as system Basepart**: *This assembly takes the place of the Basepart Part Studio. Its Geometry sketches stay.*

בדקו את הרובוט והמערכת שמופיעים, ואז לחצו **Replace as system Basepart**. תגובות שנכתבו על ה-Basepart נשארות איתו.`,
    },
    {
      title: "קישור ה-Final בשביל ה-BOM",
      body: `ה-Final assembly נמצא בדרך כלל במסמך משלו. פתחו אותו, פתחו את החלונית והשתמשו ב-**Sync it as a system's Final**: בחרו את הרובוט, ואז את אותה מערכת ברשימת **System** (היא מופיעה כי יש לה Basepart אבל עוד אין Final) ולחצו **Sync as system Final**.

מעכשיו ה-BOM של המערכת מגיע מה-Final; ה-Basepart נשאר לתלת-ממד ולתגובות.`,
    },
    {
      title: "מעבר בין Basepart ל-Final בתלת-ממד",
      body: "בעמוד ה-CAD (ובתצוגות תלת-ממד אחרות שיש בהן את שניהם), השתמשו במתג **Basepart | Final** למעלה כדי לעבור בין שני המודלים. לכל אחד יש תגובות משלו ועץ גרסאות משלו.",
    },
  ],
  tips: [
    "מנהלים מקבלים גם **Or sync as robot Basepart** ו-**Replace as robot Basepart**: ‏Basepart לכל הרובוט במקום למערכת אחת. רק מנהלים יכולים לקבוע או לשנות את זה של הרובוט.",
    "**Update Basepart** בבית החלונית של ה-Basepart מכניס שינויים מאוחרים לתלת-ממד שלו. ראו [עדכון ה-CAD או ה-Basepart](/tutorials/onshape/update-cad).",
    "סנכרון של Basepart לא יוצר חלקים ב-BOM, אז בטוח לעשות אותו מוקדם והרבה.",
  ],
  troubleshoot: [
    {
      problem: "“Open the Part Studio on its workspace (not a version)”",
      fix: "הקישור שומר את ה-workspace החי. חזרו ל-workspace הראשי של המסמך ב-Onshape, ופתחו שוב את ה-Part Studio ואת החלונית.",
    },
    {
      problem: "“Its Basepart Part Studio isn't in this document”",
      fix: "החלפה עובדת רק עם assembly באותו מסמך שבו נמצא ה-Part Studio של ה-Basepart. ל-assembly במסמך אחר, קשרו אותו במקום זה כ-Final של המערכת.",
    },
    {
      problem: "“Those sketches didn't come through. Reopen the panel.”",
      fix: "רשימת הסקיצות לא סיימה להיטען. סגרו ופתחו שוב את החלונית, חכו שהסקיצות יופיעו, ואז לחצו שוב על הכפתור.",
    },
    {
      problem: "“Connect Onshape on your OrbitParts profile page to show it in 3D”",
      fix: "קודם חברו את חשבון ה-Onshape שלכם ב**פרופיל**; בלי זה ה-Basepart מקושר אבל אי אפשר לקרוא את התלת-ממד שלו.",
    },
  ],
});
