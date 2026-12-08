type Gender = 'male' | 'female' | 'androgynous';
type Person = { first?: string; middle?: string; last?: string; gender?: Gender };
declare const petrovich: { (person: Person, grammaticalCase: 'genitive'): Person; detect_gender(middle: string): Gender };
export default petrovich;
