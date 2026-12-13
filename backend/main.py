from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from gemini import identify_food, apply_usda
import asyncio
import os
from dotenv import load_dotenv

load_dotenv()


app = FastAPI() #makes our app

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)




@app.post("/upload") #Upload images
async def upload_photo(file: UploadFile = File(...)):
    image_bytes = await file.read()

    try:
        foods = await asyncio.to_thread(identify_food, image_bytes, file.content_type)
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))
    
    for food in foods:
        apply_usda(food)
        
    return { "foods": foods}

@app.get("/") #home address
def hello():
    return {"message": "hello"} #we return this when someone visits that "/" address


