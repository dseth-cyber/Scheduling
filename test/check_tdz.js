const fs = require('fs');
const code = fs.readFileSync(process.argv[2], 'utf8');

// Search for all occurrences of 'Qo' in the minified bundle
const re = /Qo([,;=.)\]\} \n\r\t\+\-*/]|$)/g;
let match;
const positions = [];
while ((match = re.exec(code)) !== null) {
  positions.push(match.index);
}
console.log('Total occurrences of Qo:', positions.length);

// Show context around each occurrence
positions.forEach((pos, i) => {
  console.log(`\n--- Occurrence ${i+1} at position ${pos} ---`);
  console.log(code.substring(Math.max(0, pos - 60), pos + 60));
});

// Also check if Qo appears in a const/let/var declaration
const declRe = /(?:const|let|var)\s+Qo\b/g;
console.log('\n\n=== Declaration of Qo ===');
while ((match = declRe.exec(code)) !== null) {
  console.log(`Found at position ${match.index}:`, code.substring(match.index, match.index + 80));
}

// Find the function M1 and check what's near the error position
const errorPos = parseInt(process.argv[3]) || 130567;
console.log(`\n\n=== Context around error position ${errorPos} ===`);
console.log(code.substring(errorPos - 30, errorPos + 30));
