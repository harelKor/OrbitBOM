// What an empty list says while the top bar's search is set: "No parts are waiting to be made." would
// be untrue when the parts are only hidden by the search.
export const nothingText = (search: string, text: string) => (search.trim() ? `Nothing here matches “${search.trim()}”.` : text);
