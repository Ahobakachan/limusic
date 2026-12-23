import { collectCovers, catalogCoverUrl } from './cover-search.ts';
const assert = { equal(a: unknown, b: unknown) { if (a !== b) throw Error('Unexpected value: ' + String(a)); } };
assert.equal(catalogCoverUrl('http://lh3.googleusercontent.com/a'), undefined);
assert.equal(catalogCoverUrl('https://lh3.googleusercontent.com.evil.example/a'), undefined);
assert.equal(catalogCoverUrl('https://user@lh3.googleusercontent.com/a'), undefined);
assert.equal(catalogCoverUrl('https://127.0.0.1/a'), undefined);
assert.equal(collectCovers([
	{kind:'album', id:'1', title:'Album', thumbnail:'https://lh3.googleusercontent.com/a=w120-h120'},
	{kind:'album', id:'2', title:'Album duplicate', thumbnail:'https://lh3.googleusercontent.com/a=w720-h720'},
	{kind:'artist', id:'3', title:'Artist', thumbnail:'https://lh3.googleusercontent.com/b'},
], [{ video_id:'song', title:'Song', artists:'Artist', thumbnail:'https://i.ytimg.com/vi/abcdefghijk/default.jpg' }]).length, 2);
console.log('ok: approved catalog image URLs and deduplicated covers');
