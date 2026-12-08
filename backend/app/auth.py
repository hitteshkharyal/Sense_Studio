import os
from datetime import datetime,timedelta,timezone
from fastapi import APIRouter,Depends,HTTPException
from fastapi.security import OAuth2PasswordBearer
from pydantic import BaseModel,EmailStr,Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from jose import jwt,JWTError
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from .main import User,db_session
router=APIRouter(prefix="/api/auth",tags=["authentication"])
SECRET=os.getenv("JWT_SECRET","local-development-secret-change-before-deploy")
if os.getenv("ENVIRONMENT")=="production" and SECRET=="local-development-secret-change-before-deploy": raise RuntimeError("Set JWT_SECRET in production")
hasher=PasswordHasher();oauth=OAuth2PasswordBearer(tokenUrl="/api/auth/login")
class RegisterData(BaseModel):
 name:str=Field(min_length=2,max_length=120)
 email:EmailStr
 password:str=Field(min_length=10,max_length=128)
class LoginData(BaseModel):
 email:EmailStr
 password:str
def token_for(u):
 expiry=datetime.now(timezone.utc)+timedelta(hours=12)
 token=jwt.encode({"sub":str(u.id),"exp":expiry},SECRET,algorithm="HS256")
 return {"access_token":token,"token_type":"bearer","user":{"id":u.id,"name":u.name,"email":u.email}}
def require_user(token:str=Depends(oauth),d:Session=Depends(db_session))->User:
 try: uid=int(jwt.decode(token,SECRET,algorithms=["HS256"])["sub"])
 except (JWTError,ValueError,KeyError): raise HTTPException(401,"Invalid or expired token",headers={"WWW-Authenticate":"Bearer"})
 u=d.get(User,uid)
 if not u: raise HTTPException(401,"User not found",headers={"WWW-Authenticate":"Bearer"})
 return u
@router.post("/register",status_code=201)
def register(data:RegisterData,d:Session=Depends(db_session)):
 email=data.email.lower().strip()
 if d.scalar(select(User).where(User.email==email)): raise HTTPException(409,"Email is already registered")
 u=User(email=email,name=data.name.strip(),password_hash=hasher.hash(data.password));d.add(u);d.commit();d.refresh(u)
 return token_for(u)
@router.post("/login")
def login(data:LoginData,d:Session=Depends(db_session)):
 u=d.scalar(select(User).where(User.email==data.email.lower().strip()))
 if not u: raise HTTPException(401,"Invalid email or password")
 try: hasher.verify(u.password_hash,data.password)
 except VerifyMismatchError: raise HTTPException(401,"Invalid email or password")
 return token_for(u)
@router.get("/me")
def me(user:User=Depends(require_user)):
 return {"id":user.id,"name":user.name,"email":user.email}
