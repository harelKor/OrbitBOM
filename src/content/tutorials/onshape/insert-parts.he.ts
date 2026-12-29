import { hebrew } from "@/lib/tutorials/types";

// The OrbitBOM panel inside Onshape stays English in Hebrew mode, so its buttons are named in English here.
export default hebrew({
  slug: "insert-parts",
  title: "הכנסת חלקים ל-Onshape מרובוט או מהמדף",
  summary: "הכניסו חלקים מהמערכות של כל רובוט, או חלקי ספרייה מהמדף, ל-Part Studio או ל-assembly שפתוחים לכם ב-Onshape, בגרסה קבועה, ועדכנו אותם כשהמקור מתקדם.",
  keywords: ["הכנסה", "Insert", "הכנסת חלקים", "Derived", "instances", "ספרייה", "מהמדף", "מרובוט", "עדכון הכנסה", "Part Studio"],
  intro: `**Insert** עובד בכל Part Studio או assembly, מקושר או לא:

- ב-**Part Studio**, החלקים נכנסים כפיצ'ר **Derived** אחד לכל Part Studio מקור וגרסה.
- ב-**assembly**, הם נכנסים כ-**instances**.

הם תמיד נכנסים ב**גרסה** של Onshape, כך שעריכות מאוחרות במקור לא משנות את התכנון שלכם עד שתבחרו לעדכן.`,
  steps: [
    {
      title: "פתיחת Insert בחלונית",
      body: `פתחו את ה-Part Studio או ה-assembly ב-**workspace** שלו ואת חלונית **OrbitBOM**. במסמך מקושר לחצו על האריח **Insert**; בכל אחר, לחצו **⤓ Insert parts from a robot or the shelf** למטה.

ל-Insert יש שלוש לשוניות: **From robot**, **From shelf** ו-**Inserted here**.`,
    },
    {
      title: "בחירת הרובוט והגרסה",
      body: `אם יש יותר מרובוט אחד, בחרו אותו תחת **Which robot?**. תצוגת התלת-ממד של הרובוט נפתחת, כל מערכת בעדכון ה-CAD החדש ביותר שלה; השורה שמתחת לכפתורים אומרת מה מוצג (*Showing: V12 (CAD update Nov 20)*). מערכת שה-BOM שלה עודכן אחרי ה-CAD, או שרק ה-BOM שלה עודכן, מוצגת בגרסת ה-BOM שלה, ומשם גם נכנסים החלקים (*V12 (BOM update Nov 20)*).

- **Basepart | Final** בוחר מאיזה מודל לקחת חלקים.
- רשימת **Whole robot**: בחרו מערכת כדי לבודד אותה. עץ הגרסאות שלה מופיע מתחת לתצוגה: הקישו על גרסה כדי להכניס ממנה במקום. תת-גרסאות כמו *V12 v1* אי אפשר להכניס: בחרו גרסת **V…**.`,
    },
    {
      title: "בחירת חלקים ולחיצה על Insert",
      body: `לחצו על חלקים בתצוגת התלת-ממד כדי לבחור אותם; לחצו שוב על חלק שנבחר כדי להוריד אותו, או גררו תיבה סביב כמה. \`Esc\` מנקה. הרשימה שמתחת לתצוגה מראה כל חלק שנבחר, את המערכת והגרסה שלו (בכתום כשאי אפשר להכניס אותו).

לחצו **Insert** (או לחיצה ימנית על חלק ← **Insert**). כשזה נגמר החלונית אומרת מה נכנס, למשל *Inserted 3 parts from Intake · Final · V12.*`,
    },
    {
      title: "או לקחת חלק ספרייה מהמדף",
      body: "ב-**From shelf**, הרשימה מכילה פריטי מלאי שמקושר אליהם חלק ב-Onshape (מיסבים, מנועים, האבים…). הקלידו ב-**Search the shelf**, הקישו על הפריטים שאתם רוצים (הקשה נוספת מורידה) ולחצו **Insert**. כל אחד נכנס בגרסה החדשה ביותר של מסמך ה-Onshape שלו.",
    },
    {
      title: "לשמור על ההכנסות מעודכנות (Inserted here)",
      body: `**Inserted here** מציג כל מה ש-OrbitParts הכניסה ללשונית הזו: מה, כמה חלקים, **Derived** או **Instances**, ומתי. כשלמערכת המקור יש גרסה חדשה יותר, השורה מראה **Newer: V13** וכפתור **Update**.

- ב-Part Studio, **Update** מזיז את פיצ'ר ה-Derived לגרסה הזו.
- ב-assembly, ‏OrbitParts עוד לא יכולה להחליף instances: החלונית אומרת לכם ללחוץ לחיצה ימנית על כל instance ב-Onshape ← **Change version…** ולבחור את הגרסה החדשה.`,
    },
  ],
  tips: [
    "‏Insert קורא רק את הנתונים של OrbitParts עצמה עד שלוחצים **Insert** או **Update**: עיון ברובוטים, בגרסאות ובמדף לא עולה קריאות Onshape.",
    "**Open CAD page ↗** למעלה פותח את אותו רובוט בעמוד ה-CAD בלשונית חדשה, אם צריך תגובות או את עץ הגרסאות המלא.",
    "גרסה שאף פעם לא פתחתם אולי עוד לא נשמרה: פתחו אותה פעם אחת בעמוד ה-CAD כדי שתיבנה, ואז חזרו.",
  ],
  troubleshoot: [
    {
      problem: "“Only the CAD Team can insert parts.”",
      fix: "הכנסה כותבת למסמכי Onshape, אז היא לצוות ה-CAD ולמנהלים.",
    },
    {
      problem: "“Open the document's workspace (not a version) to insert into it.”",
      fix: "אתם מסתכלים על גרסת Onshape, שאי אפשר לשנות. חזרו ל-workspace הראשי ופתחו שוב את החלונית.",
    },
    {
      problem: "“… is a sub-version with no Onshape version to insert from. Pick a version (V…).”",
      fix: "תת-גרסאות (V12 v1) קיימות רק ב-OrbitParts. הקישו על גרסת V… בעץ, או צרו אחת עם Update CAD כש-**Create version** מסומן.",
    },
    {
      problem: "“No inventory item has an Onshape part linked yet.”",
      fix: "פריטי מדף צריכים שהחלק שלהם ב-Onshape יקושר בפריט לפני שאפשר להכניס אותם.",
    },
    {
      problem: "חלק מהחלקים מופיעים כמדולגים",
      fix: "חלקי ספרייה עם קונפיגורציה (חלק אחד עם הרבה אורכים או גדלים) עוד אי אפשר להכניס. הכניסו אותם דרך חלון ה-Insert של Onshape עצמו.",
    },
  ],
});
