import { app } from "./app.js"
import { env } from "./config/env.js"

// Vercel imports the default export as a serverless function; locally we listen on a port.
if (!process.env.VERCEL) {
  app.listen(env.port, () => {
    console.log(`Caterly API listening on http://localhost:${env.port}`)
  })
}

export default app
