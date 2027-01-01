const CHART_PICTURE = /\b(?:(?:bar|column|line|pie|climate|flow) ?(?:chart|graph|diagram)s?|histogram|charts?|infographic|[xy]-ax(?:is|es)|(?:vertical|horizontal) ax(?:is|es)|coordinate (?:grid|plane|system)|number line|time ?line|calendar|spreadsheet|data table|labell?ed diagram|map (?:of|showing))\b/iu;
/** A picture asked of the image model that it cannot draw right: charts, scales, tables and maps have an exact number of parts. */
export const asksForChart = (imagePrompt: string | undefined) => CHART_PICTURE.test((imagePrompt ?? "").replace(/\b(?:no|not|without|never)\b[^.;]*/giu, ""));
