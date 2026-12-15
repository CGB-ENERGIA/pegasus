const query = `
[out:json][timeout:20];
node["amenity"="fuel"](-3.75,-45.55,-3.55,-45.25);
out body;
`;

for (const endpoint of [
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass-api.de/api/interpreter"
]) {
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `data=${encodeURIComponent(query)}`
    });
    const text = await response.text();
    console.log(endpoint, response.status, text.slice(0, 220));
  } catch (error) {
    console.log(endpoint, "ERR", error.message);
  }
}
