export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req, res) {

  if(req.method !== "POST"){

    return res.status(405).json({
      error:"Method not allowed"
    });

  }

  try {

    const chunks = [];

    for await (const chunk of req){

      chunks.push(chunk);

    }

    const buffer =
    Buffer.concat(chunks);

    const response =
    await fetch(
      "https://api.openai.com/v1/audio/transcriptions",
      {

        method:"POST",

        headers:{
          "Authorization":
          `Bearer ${process.env.OPENAI_API_KEY}`,
          "Content-Type":
          req.headers["content-type"]
        },

        body:buffer

      }
    );

    const data =
    await response.json();

    console.log(data);

    return res.status(200).json(data);

  }
  catch(err){

    console.log(err);

    return res.status(500).json({
      error:err.message
    });

  }

}