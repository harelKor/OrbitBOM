import { hebrew } from "@/lib/tutorials/types";

// The OrbitBOM panel inside Onshape stays English in Hebrew mode, so its buttons are named in English here.
export default hebrew({
  slug: "geometry-sketches",
  title: "הצגת הסקיצות של Basepart בתלת-ממד (Geometry)",
  summary: "בחרו אילו סקיצות מה-Part Studio של ה-Basepart תצוגות התלת-ממד מציירות, כמו קו המתאר של השלדה או המסלול של הזרוע, והציגו או הסתירו אותן עם Shift+H.",
  keywords: ["סקיצות", "סקיצה", "Geometry", "קווים", "מתאר", "Shift H", "Basepart", "הצגת סקיצות"],
  intro: "ב-Part Studio של Basepart יש בדרך כלל סקיצות שמסבירות את התכנון: קו המתאר של השלדה, הקשת של זרוע, המסלול של חלק המשחק. **Geometry** בוחר אילו מהן תצוגות התלת-ממד של OrbitParts מציירות, כקווים דקים ליד החלקים.",
  steps: [
    {
      title: "פתיחת Geometry מהחלונית של ה-Basepart",
      body: `פתחו ב-Onshape את ה-Part Studio של ה-Basepart (או את ה-assembly שלו) ואת חלונית **OrbitBOM**. בבית של ה-Basepart (*Robot · Basepart* למעלה), לחצו **Geometry** (*Choose the sketches the 3D views show*).

רשימת הסקיצות נטענת מ-Onshape אחרי רגע (*Loading the sketches…*).`,
    },
    {
      title: "סימון הסקיצות להצגה",
      body: `סמנו כל סקיצה שאתם רוצים בתלת-ממד. כדי לסמן הרבה בבת אחת, הקלידו חלק מהשם שלהן ב-**Sketch name, e.g. Geometry** ולחצו **Tick**: כל סקיצה עם השם הזה מסומנת. הספירה מתחת לרשימה אומרת כמה נבחרו.

סקיצה שנמחקה ב-Onshape נשארת ברשימה כדי שתוכלו להוריד את הסימון שלה.`,
    },
    {
      title: "שמירה עם Save Geometry",
      body: "לחצו **Save Geometry** (*Saving…*). החלונית חוזרת לבית שלה והתלת-ממד של ה-Basepart נבנה מחדש עם הסקיצות החדשות.",
    },
    {
      title: "הצגה או הסתרה בתלת-ממד",
      body: `בעמוד ה-CAD, הסקיצות מופיעות כקווים איפה ש-Onshape מצייר אותן. לחצו \`Shift H\` כדי להציג או להסתיר את כולן. אפשר לבחור, לבודד ולמדוד אותן כמו חלקים.

> במודל ה-**Final** הסקיצות מתחילות מוסתרות: לחצו \`Shift H\` כדי לראות אותן.`,
    },
  ],
  tips: [
    "אותו בורר סקיצות נמצא ב-**Sync as system Basepart**, כך שאפשר לבחור אותן כבר כשמקשרים את ה-Part Studio בפעם הראשונה.",
    "שמירת Geometry מוציאה כמה קריאות Onshape (רחפו מעל הכפתור כדי לראות כמה), אז בחרו הכל ושמרו פעם אחת.",
  ],
  troubleshoot: [
    {
      problem: "“This Basepart has no Part Studio to take sketches from”",
      fix: "‏Geometry קורא סקיצות מה-Part Studio של ה-Basepart. קודם סנכרנו את ה-Part Studio כ-Basepart; assembly שהחליף אותו שומר על הסקיצות שלו.",
    },
    {
      problem: "“Only an admin can change the robot's Geometry.”",
      fix: "ה-Basepart של כל הרובוט שייך רק למנהלים. ה-Basepart של מערכת פתוח לצוות ה-CAD.",
    },
    {
      problem: "“Connect Onshape on your OrbitParts profile page to list the sketches.”",
      fix: "הצגת רשימת הסקיצות קוראת מ-Onshape עם החשבון שלכם. חברו אותו ב**פרופיל**, ואז פתחו שוב את החלונית.",
    },
    {
      problem: "“This Part Studio has no sketches.”",
      fix: "אין מה לבחור ב-Part Studio הזה. צרו את הסקיצות ב-Onshape, ואז פתחו שוב את Geometry.",
    },
  ],
});
