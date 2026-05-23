import formidable from "formidable";
import fs from "fs";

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

    const data =
    await new Promise((resolve,reject)=>{

      const form =
      formidable({});

      form.parse(req,
      (err,fields,files)=>{

        if(err){
          reject(err);
          return;
        }

        resolve(files);

      });

    });

    const file =
    data.file[0];

    const formData =
    new FormData();

    formData.append(
      "file",
      new Blob([
        fs.readFileSync(
          file.filepath
        )
      ]),
      "voice.webm"
    );

    formData.append(
      "model",
      "whisper-1"
    );

    const response =
    await fetch(
      "https://api.openai.com/v1/audio/transcriptions",
      {
        method:"POST",

        headers:{
          Authorization:
          `Bearer ${process.env.OPENAI_API_KEY}`
        },

        body:formData
      }
    );

    const result =
    await response.json();

    console.log(result);

    return res.status(200).json(result);

  }
  catch(err){

    console.log(err);

    return res.status(500).json({
      error:err.message
    });

  }

}