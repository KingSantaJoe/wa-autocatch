import fs from 'fs';
import sharp from 'sharp';

// Same dHash logic so the signatures match perfectly
async function getDHash(imageBuffer) {
    try {
        const { data } = await sharp(imageBuffer)
            .resize(9, 8, { fit: 'fill' })
            .grayscale()
            .raw()
            .toBuffer({ resolveWithObject: true });

        let hash = "";
        for (let row = 0; row < 8; row++) {
            for (let col = 0; col < 8; col++) {
                const left = data[row * 9 + col];
                const right = data[row * 9 + col + 1];
                hash += left > right ? "1" : "0";
            }
        }
        return BigInt("0b" + hash).toString(16).padStart(16, '0');
    } catch (e) {
        return null;
    }
}

async function seedDatabase() {
    console.log("🚀 Booting up the Omniscience Protocol...");
    let hashes = {};
    
    // Grabbing the first 151 for Gen 1. 
    // Change this to 1025 if you want literally every single one to ever exist.
    const maxPokemon = 1025; 

    // Fetch the master list of names first so it's fast
    console.log("📥 Fetching Pokémon master list...");
    const res = await fetch(`https://pokeapi.co/api/v2/pokemon?limit=${maxPokemon}`);
    const data = await res.json();
    const pokemonList = data.results;

    for (let i = 0; i < pokemonList.length; i++) {
        const id = i + 1;
        // Capitalize the first letter so it looks clean in the chat
        const name = pokemonList[i].name.charAt(0).toUpperCase() + pokemonList[i].name.slice(1);
        
        try {
            // Most WA bots use the Official Artwork. If yours uses pixel sprites, 
            // swap this URL to: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`
            const imgUrl = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`;
            
            const imgRes = await fetch(imgUrl);
            if (!imgRes.ok) continue;
            
            const arrayBuffer = await imgRes.arrayBuffer();
            const buffer = Buffer.from(arrayBuffer);
            
            const hash = await getDHash(buffer);
            if (hash) {
                hashes[hash] = name;
                process.stdout.write(`\r✅ Hashed: ${name} (${id}/${maxPokemon})`);
            }
        } catch (err) {
            console.log(`\n❌ Failed to hash ${name}`);
        }
    }
    
    fs.writeFileSync('./pokemon_hashes.json', JSON.stringify(hashes, null, 2));
    console.log("\n\n🔥 Database seeded! You are now God.");
}

seedDatabase();